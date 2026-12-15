import { mergeTodos, sameTodos } from './merge';
import { toSaved, toTodos, type Todo } from './todos';

/** A signed-in user. */
export interface CloudUser {
	id: string;
	email: string | null;
}

/** The list as the server has it. Revision 0 means the user has no list there yet. */
export interface RemoteList {
	revision: number;
	todos: Todo[];
}

/**
 * Everything the app needs from the server. The Supabase implementation is below; tests use an
 * in-memory one.
 */
export interface CloudBackend {
	getUser(): Promise<CloudUser | null>;
	/** Called on sign-in and sign-out, including sign-in from a link opened in this tab. */
	onUserChange(listener: (user: CloudUser | null) => void): () => void;
	/** Emails a sign-in link (and code, if the email template includes it). */
	sendSignInEmail(email: string): Promise<void>;
	/** Signs in with the code from the email. */
	verifyCode(email: string, code: string): Promise<void>;
	/** Signs out on this device only. */
	signOut(): Promise<void>;
	load(userId: string): Promise<RemoteList>;
	/** Saves if the server is still at `expectedRevision`. Returns the new revision, or null if it was not. */
	save(expectedRevision: number, todos: Todo[]): Promise<number | null>;
	/** Calls `onChange` when the user's list changes on the server. */
	subscribe(userId: string, onChange: () => void): () => void;
}

/** Bounds retries when other devices keep saving in between; each retry merges their change in. */
const MAX_ATTEMPTS = 5;

export class SyncConflictError extends Error {
	constructor() {
		super('The list kept changing on another device. Try again in a moment.');
	}
}

/**
 * One round of sync: fetch the server's list, merge it with this device's (relative to `base`,
 * the list both last agreed on), and save the result if it differs from the server's. Returns
 * the new agreed list, which the caller stores as the next base and merges into the screen.
 */
export async function syncList(backend: CloudBackend, userId: string, mine: readonly Todo[], base: readonly Todo[]): Promise<RemoteList> {
	for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
		const remote = await backend.load(userId);
		const merged = mergeTodos(base, mine, remote.todos);
		if (sameTodos(merged, remote.todos)) return { revision: remote.revision, todos: merged };
		const revision = await backend.save(remote.revision, merged);
		if (revision !== null) return { revision, todos: merged };
		// Another device saved first: fetch its list and merge again.
	}
	throw new SyncConflictError();
}

const BASE_PREFIX = 'todo-list.sync.';

/** The list this device and the server last agreed on, per user. */
export function loadBase(userId: string): Todo[] {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(BASE_PREFIX + userId) ?? '[]');
		return Array.isArray(parsed) ? toTodos(parsed) : [];
	} catch {
		return [];
	}
}

export function saveBase(userId: string, todos: readonly Todo[]): void {
	try {
		localStorage.setItem(BASE_PREFIX + userId, JSON.stringify(todos.map(toSaved)));
	} catch {
		// Storage full or unavailable: the next sync merges against an older base, which only
		// means a todo deleted elsewhere may come back.
	}
}

export function clearBase(userId: string): void {
	try {
		localStorage.removeItem(BASE_PREFIX + userId);
	} catch {
		// Nothing to clear.
	}
}

/** Runs `task` while no other tab of this app is syncing, where the browser supports Web Locks. */
export async function withSyncLock<T>(task: () => Promise<T>): Promise<T> {
	const locks = (navigator as Partial<Navigator>).locks;
	if (!locks) return task();
	return locks.request('todo-list.sync', task);
}

export interface CloudConfig {
	url: string;
	key: string;
	/** Where the sign-in link returns to: the app's own address. */
	redirectTo: string;
}

/** The Supabase settings baked in at build time, or null when sync is not set up. */
export function cloudConfig(): CloudConfig | null {
	const url = import.meta.env.VITE_SUPABASE_URL?.trim();
	const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
	if (!url || !key) return null;
	return { url, key, redirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).href };
}

function fail(error: { message: string } | null): void {
	if (error) throw new Error(error.message);
}

/**
 * The Supabase implementation. The client library is loaded on first use, so it is not in the
 * main bundle and costs nothing when sync is not set up.
 */
export function supabaseBackend({ url, key, redirectTo }: CloudConfig): CloudBackend {
	const client = import('@supabase/supabase-js').then(({ createClient }) =>
		createClient(url, key, {
			auth: {
				storageKey: 'todo-list.auth',
				persistSession: true,
				autoRefreshToken: true,
				// Sign-in links return with the session in the URL; take it from there.
				detectSessionInUrl: true,
				// Not PKCE: that only works if the link is opened in the browser that asked for it,
				// and on phones mail apps often open links somewhere else.
				flowType: 'implicit',
			},
		}),
	);

	const toUser = (user: { id: string; email?: string | undefined } | null | undefined): CloudUser | null =>
		user ? { id: user.id, email: user.email ?? null } : null;

	return {
		async getUser() {
			const { data } = await (await client).auth.getSession();
			return toUser(data.session?.user);
		},
		onUserChange(listener) {
			let unsubscribe: (() => void) | null = null;
			let stopped = false;
			void client.then((supabase) => {
				if (stopped) return;
				const { data } = supabase.auth.onAuthStateChange((_event, session) => {
					// Defer: the auth library holds a lock while it calls listeners, and the listener
					// may call back into it.
					setTimeout(() => { listener(toUser(session?.user)); }, 0);
				});
				unsubscribe = () => { data.subscription.unsubscribe(); };
			});
			return () => {
				stopped = true;
				unsubscribe?.();
			};
		},
		async sendSignInEmail(email) {
			const { error } = await (await client).auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } });
			fail(error);
		},
		async verifyCode(email, code) {
			const { error } = await (await client).auth.verifyOtp({ email, token: code, type: 'email' });
			fail(error);
		},
		async signOut() {
			const { error } = await (await client).auth.signOut({ scope: 'local' });
			fail(error);
		},
		async load(userId) {
			const { data, error } = await (await client)
				.from('todo_lists')
				.select('todos, revision')
				.eq('user_id', userId)
				.maybeSingle<{ todos: unknown; revision: number }>();
			fail(error);
			if (!data) return { revision: 0, todos: [] };
			return { revision: data.revision, todos: Array.isArray(data.todos) ? toTodos(data.todos) : [] };
		},
		async save(expectedRevision, todos) {
			const response = await (await client).rpc('save_todo_list', {
				expected_revision: expectedRevision,
				new_todos: todos.map(toSaved),
			});
			fail(response.error);
			// null when the list changed on the server since `expectedRevision`.
			const revision: unknown = response.data;
			return typeof revision === 'number' ? revision : null;
		},
		subscribe(userId, onChange) {
			let unsubscribe: (() => void) | null = null;
			let stopped = false;
			void client.then((supabase) => {
				if (stopped) return;
				const channel = supabase
					.channel(`todo-list:${userId}`)
					.on('postgres_changes', { event: '*', schema: 'public', table: 'todo_lists', filter: `user_id=eq.${userId}` }, () => { onChange(); })
					.subscribe();
				unsubscribe = () => { void supabase.removeChannel(channel); };
			});
			return () => {
				stopped = true;
				unsubscribe?.();
			};
		},
	};
}
