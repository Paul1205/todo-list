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
	/** Shared lists, by id, as supabase/schema.sql keeps them. */
	shared = new Map<string, FakeSharedList>();
	/** Tokens of signed-in sessions (one per device), and whose they are. */
	private tokens = new Map<string, { id: string; email: string }>();
	/** User ids by email: the first to sign in gets USER_ID, whose list is `todos` above. */
	private users = new Map<string, string>();
	/** The other users' own lists. */
	private others = new Map<string, { revision: number; todos: Record<string, unknown>[] }>();

	sharedTexts(name: string): unknown[] {
		return [...this.shared.values()].find((list) => list.name === name)?.todos.map((todo) => todo.text) ?? [];
	}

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
		const userId = this.users.get(email) ?? (this.users.size === 0 ? USER_ID : crypto.randomUUID());
		this.users.set(email, userId);
		const token = [
			base64url({ alg: 'HS256', typ: 'JWT' }),
			base64url({ sub: userId, email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600, session_id: crypto.randomUUID() }),
			'signature',
		].join('.');
		this.tokens.set(token, { id: userId, email });
		return {
			access_token: token,
			token_type: 'bearer',
			expires_in: 3600,
			expires_at: now + 3600,
			refresh_token: 'refresh-token',
			user: {
				id: userId,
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
		const user = this.tokens.get(token);
		if (!user) {
			return json(401, { code: '42501', message: 'permission denied' });
		}
		if (user.id !== USER_ID && (url.pathname === '/rest/v1/todo_lists' || url.pathname === '/rest/v1/rpc/save_todo_list')) {
			// Anyone else's own list: just enough to sync it.
			const own = this.others.get(user.id) ?? { revision: 0, todos: [] };
			this.others.set(user.id, own);
			if (request.method() === 'GET') return json(200, own.revision === 0 ? [] : [{ todos: own.todos, revision: own.revision }]);
			const { expected_revision: expected, new_todos: todos } = body as { expected_revision: number; new_todos: Record<string, unknown>[] };
			if (expected !== own.revision) return json(200, null);
			own.revision += 1;
			own.todos = todos;
			return json(200, own.revision);
		}
		const shared = this.sharedRequest(url, request.method(), body, user);
		if (shared) return json(shared.status, shared.data);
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

	/** Shared lists, as the functions in supabase/schema.sql answer; null for other requests. */
	private sharedRequest(url: URL, method: string, body: unknown, user: { id: string; email: string }): { status: number; data: unknown } | null {
		const args = (body ?? {}) as Record<string, unknown>;
		const isMember = (list: FakeSharedList | undefined): list is FakeSharedList => list?.members.some((member) => member.user_id === user.id) ?? false;
		const gone = { status: 403, data: { code: '42501', message: 'You are no longer in this shared list.' } };
		const mine = () => {
			const list = this.shared.get(String(args.list));
			return isMember(list) ? list : null;
		};
		if (url.pathname === '/rest/v1/shared_lists' && method === 'GET') {
			const id = /^eq\.(.+)$/.exec(url.searchParams.get('id') ?? '')?.[1];
			if (id !== undefined) {
				const list = this.shared.get(id);
				return { status: 200, data: isMember(list) ? [{ todos: list.todos, revision: list.revision }] : [] };
			}
			const lists = [...this.shared.values()].filter(isMember);
			return { status: 200, data: lists.map(({ id: listId, name, owner_id, created_at, members }) => ({ id: listId, name, owner_id, created_at, shared_list_members: members })) };
		}
		switch (url.pathname) {
			case '/rest/v1/rpc/create_shared_list': {
				const id = crypto.randomUUID();
				const now = new Date().toISOString();
				this.shared.set(id, {
					id,
					name: String(args.list_name).trim(),
					owner_id: user.id,
					created_at: now,
					revision: 1,
					todos: (args.list_todos ?? []) as Record<string, unknown>[],
					invite: null,
					members: [{ user_id: user.id, email: user.email, joined_at: now }],
				});
				return { status: 200, data: id };
			}
			case '/rest/v1/rpc/save_shared_list': {
				const list = mine();
				if (!list) return gone;
				if (args.expected_revision !== list.revision) return { status: 200, data: null };
				list.revision += 1;
				list.todos = args.new_todos as Record<string, unknown>[];
				return { status: 200, data: list.revision };
			}
			case '/rest/v1/rpc/rename_shared_list': {
				const list = mine();
				if (!list) return gone;
				list.name = String(args.list_name).trim();
				return { status: 200, data: null };
			}
			case '/rest/v1/rpc/shared_list_invite': {
				const list = mine();
				if (!list) return gone;
				if (args.invite_action === 'new') list.invite = crypto.randomUUID();
				if (args.invite_action === 'off') list.invite = null;
				return { status: 200, data: list.invite };
			}
			case '/rest/v1/rpc/join_shared_list': {
				const list = [...this.shared.values()].find((found) => found.invite !== null && found.invite === args.invite);
				if (!list) return { status: 404, data: { code: 'P0002', message: 'This invite link no longer works. Ask for a new one.' } };
				if (!list.members.some((member) => member.user_id === user.id)) list.members.push({ user_id: user.id, email: user.email, joined_at: new Date().toISOString() });
				return { status: 200, data: list.id };
			}
			case '/rest/v1/rpc/leave_shared_list': {
				const list = mine();
				if (!list) return gone;
				list.members = list.members.filter((member) => member.user_id !== user.id);
				if (list.owner_id === user.id) {
					const heir = list.members[0];
					if (heir) list.owner_id = heir.user_id;
					else this.shared.delete(list.id);
				}
				return { status: 200, data: null };
			}
			case '/rest/v1/rpc/remove_shared_list_member': {
				const list = mine();
				if (!list) return gone;
				if (list.owner_id !== user.id) return { status: 403, data: { code: '42501', message: 'Only the list\'s owner can remove people.' } };
				list.members = list.members.filter((member) => member.user_id !== args.member);
				return { status: 200, data: null };
			}
			case '/rest/v1/rpc/delete_shared_list': {
				const list = mine();
				if (!list) return gone;
				if (list.owner_id !== user.id) return { status: 403, data: { code: '42501', message: 'Only the list\'s owner can delete it.' } };
				this.shared.delete(list.id);
				return { status: 200, data: null };
			}
			default:
				return null;
		}
	}
}

interface FakeSharedList {
	id: string;
	name: string;
	owner_id: string;
	created_at: string;
	revision: number;
	todos: Record<string, unknown>[];
	invite: string | null;
	members: { user_id: string; email: string; joined_at: string }[];
}
