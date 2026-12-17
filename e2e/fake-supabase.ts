import type { BrowserContext, Request, Route } from '@playwright/test';

/** Must match VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in playwright.config.ts. */
export const SUPABASE_URL = 'http://127.0.0.1:54321';
export const SUPABASE_KEY = 'e2e-anon-key';
export const CODE = '123456';

const USER_ID = '7d4f1c2a-0b6e-4c8a-9f3d-2e1b5a6c7d8e';

function base64url(value: object): string {
	return Buffer.from(JSON.stringify(value)).toString('base64url');
}

/**
 * Just enough of a Supabase project (auth by email code, the todo_lists table and the
 * save_todo_list function) to run the real client library against. Shared by every browser
 * context passed to `attach`, so two contexts act as two devices on one account.
 */
export class FakeSupabase {
	revision = 0;
	todos: Record<string, unknown>[] = [];
	/** Set once the account is deleted. */
	deleted = false;
	calendarToken: string | null = null;
	/** Earlier versions of the list, newest first: here every save keeps one. */
	versions: { id: number; saved_at: string; todo_count: number; todos: Record<string, unknown>[] }[] = [];
	/** Every request, for assertions about what the app sent. */
	requests: { method: string; path: string; search: URLSearchParams; body: unknown }[] = [];
	/** Tokens of signed-in sessions: one per device. */
	private tokens = new Set<string>();

	texts(): unknown[] {
		return this.todos.map((todo) => todo.text);
	}

	async attach(context: BrowserContext): Promise<void> {
		await context.route(`${SUPABASE_URL}/**`, (route, request) => this.handle(route, request));
		// Realtime: accept the socket and say nothing, so the app falls back to syncing on load,
		// on focus and after its own changes, which is what these tests check.
		await context.routeWebSocket(`${SUPABASE_URL.replace('http', 'ws')}/**`, () => {
			// Never answers: the client keeps retrying in the background, which is harmless here.
		});
	}

	private session(email: string) {
		const now = Math.floor(Date.now() / 1000);
		const token = [
			base64url({ alg: 'HS256', typ: 'JWT' }),
			base64url({ sub: USER_ID, email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600, session_id: crypto.randomUUID() }),
			'signature',
		].join('.');
		this.tokens.add(token);
		return {
			access_token: token,
			token_type: 'bearer',
			expires_in: 3600,
			expires_at: now + 3600,
			refresh_token: 'refresh-token',
			user: {
				id: USER_ID,
				aud: 'authenticated',
				role: 'authenticated',
				email,
				app_metadata: { provider: 'email' },
				user_metadata: {},
				created_at: new Date().toISOString(),
			},
		};
	}

	private async handle(route: Route, request: Request): Promise<void> {
		const url = new URL(request.url());
		const body: unknown = request.postData() ? request.postDataJSON() : null;
		this.requests.push({ method: request.method(), path: url.pathname, search: url.searchParams, body });
		const json = (status: number, data: unknown) => route.fulfill({
			status,
			contentType: 'application/json',
			headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
			body: JSON.stringify(data),
		});

		if (request.method() === 'OPTIONS') return json(200, {});
		if (request.headers().apikey !== SUPABASE_KEY) return json(401, { message: 'Invalid API key' });

		if (url.pathname === '/auth/v1/otp') return json(200, {});
		if (url.pathname === '/auth/v1/verify') {
			const { email, token } = body as { email: string; token: string };
			if (token !== CODE) return json(403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
			return json(200, this.session(email));
		}
		const token = request.headers().authorization?.replace(/^Bearer /, '') ?? '';
		if (url.pathname === '/auth/v1/logout') {
			this.tokens.delete(token);
			return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
		}

		// The data API needs the signed-in user's token, as row level security would.
		if (!this.tokens.has(token)) {
			return json(401, { code: '42501', message: 'permission denied' });
		}
		if (url.pathname === '/rest/v1/todo_lists' && request.method() === 'GET') {
			return json(200, this.revision === 0 ? [] : [{ todos: this.todos, revision: this.revision }]);
		}
		if (url.pathname === '/rest/v1/todo_list_versions' && request.method() === 'GET') {
			const id = /^eq\.(\d+)$/.exec(url.searchParams.get('id') ?? '')?.[1];
			if (id === undefined) return json(200, this.versions.map(({ id: versionId, saved_at, todo_count }) => ({ id: versionId, saved_at, todo_count })));
			const version = this.versions.find((kept) => kept.id === Number(id));
			// .single() asks for one object rather than an array.
			return version ? json(200, { todos: version.todos }) : json(406, { code: 'PGRST116', message: 'no rows' });
		}
		if (url.pathname === '/rest/v1/rpc/save_todo_list' && this.deleted) {
			return json(403, { code: '42501', message: 'This account was deleted. Sign out on this device.' });
		}
		if (url.pathname === '/rest/v1/rpc/save_todo_list') {
			const { expected_revision: expected, new_todos: todos } = body as { expected_revision: number; new_todos: Record<string, unknown>[] };
			if (expected !== this.revision) return json(200, null);
			if (this.revision > 0) {
				const count = this.todos.filter((todo) => !('deletedAt' in todo)).length;
				this.versions.unshift({ id: this.revision, saved_at: new Date().toISOString(), todo_count: count, todos: this.todos });
			}
			this.revision += 1;
			this.todos = todos;
			return json(200, this.revision);
		}
		if (url.pathname === '/rest/v1/rpc/calendar_feed') {
			// As supabase/schema.sql: get, new (replacing) or off.
			const { feed_action: action } = body as { feed_action: string };
			if (action === 'new') this.calendarToken = crypto.randomUUID();
			if (action === 'off') this.calendarToken = null;
			return json(200, this.calendarToken);
		}
		if (url.pathname === '/rest/v1/rpc/delete_my_account') {
			// The tokens stay valid until they expire, as real ones do; saving is refused from now on.
			this.revision = 0;
			this.todos = [];
			this.deleted = true;
			return json(200, null);
		}
		return json(404, { message: `Not faked: ${request.method()} ${url.pathname}` });
	}
}
