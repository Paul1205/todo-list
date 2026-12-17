import { mergeTodos, sameTodos } from './merge';
import type { PushDevice } from './push';
import { readSavedTodos, saveTodos, toSaved, toTodos, type Todo } from './todos';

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
	/** Deletes the signed-in user's account and the list saved in it. */
	deleteAccount(): Promise<void>;
	load(userId: string): Promise<RemoteList>;
	/** Saves if the server is still at `expectedRevision`. Returns the new revision, or null if it was not. */
	save(expectedRevision: number, todos: Todo[]): Promise<number | null>;
	/** Calls `onChange` when the user's list changes on the server. */
	subscribe(userId: string, onChange: () => void): () => void;
	/** The server's public key for push reminders, or null if they are not set up. */
	pushKey(): Promise<string | null>;
	/** Sends this device's reminders to the signed-in user's account. */
	savePushDevice(device: PushDevice): Promise<void>;
	/** Stops reminders to the device with this endpoint. */
	deletePushDevice(endpoint: string): Promise<void>;
	/**
	 * The signed-in user's calendar feed link: 'get' reads it (null if there is none), 'new' makes
	 * one, replacing any old one, and 'off' deletes it (null).
	 */
	calendarFeed(action: CalendarAction): Promise<string | null>;
	/** The signed-in user's earlier versions of the list, newest first. */
	listVersions(): Promise<ListVersion[]>;
	/** The todos in one of them. */
	loadVersion(id: number): Promise<Todo[]>;
}

export type CalendarAction = 'get' | 'new' | 'off';

/** An earlier version of the list, kept by the server (supabase/schema.sql). */
export interface ListVersion {
	id: number;
	/** When this version was saved, as an ISO timestamp. */
	savedAt: string;
	/** Todos in it, not counting those in Recently deleted. */
	count: number;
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

const OWNER_KEY = 'todo-list.sync.owner';

/** The user whose list is on this device, or null if it is not from an account. */
export function loadOwner(): string | null {
	try {
		return localStorage.getItem(OWNER_KEY);
	} catch {
		return null;
	}
}

function saveOwner(userId: string | null): void {
	try {
		if (userId === null) localStorage.removeItem(OWNER_KEY);
		else localStorage.setItem(OWNER_KEY, userId);
	} catch {
		// Without storage there is no list left behind to protect.
	}
}

/** What syncing this device did. */
export interface DeviceSync {
	/** The device's list now: what the server has, plus changes made here meanwhile. */
	list: Todo[];
	/** What the server has: the new base. */
	agreed: Todo[];
	/** The saved list `list` was merged from, to merge it into the screen the same way. */
	before: Todo[];
	/** The device held another account's list, which was replaced rather than merged. */
	replacedOtherAccount: boolean;
}

/**
 * Syncs the list saved on this device for `userId`. Call it holding the sync lock: it reads the
 * saved list, the base and the list's owner, and writes all three back together, so another tab
 * or a crash can never leave the base ahead of the saved list (which would make the next sync
 * undo other devices' changes). `fallback` is used when storage is unavailable. Returns null if
 * `userId` is no longer signed in, e.g. because another tab signed out while this one waited.
 */
export async function syncDevice(backend: CloudBackend, userId: string, fallback: readonly Todo[]): Promise<DeviceSync | null> {
	if ((await backend.getUser())?.id !== userId) return null;
	// A list left by another account (its session ended without signing out) must not be
	// uploaded into this one.
	const owner = loadOwner();
	const otherAccount = owner !== null && owner !== userId;
	const read = () => (otherAccount ? [] : readSavedTodos() ?? [...fallback]);
	const mine = read();
	const synced = await syncList(backend, userId, mine, otherAccount ? [] : loadBase(userId));
	// Changes saved here (by any tab) while the request was out are merged in, not overwritten.
	const now = read();
	const list = sameTodos(now, mine) ? synced.todos : mergeTodos(mine, now, synced.todos);
	// The list first: if only it is written, the next sync merely re-sends what the server has.
	saveTodos(list);
	saveBase(userId, synced.todos);
	saveOwner(userId);
	return { list, agreed: synced.todos, before: now, replacedOtherAccount: otherAccount };
}

/** After signing out: the device no longer holds anyone's list. */
/** After the account is deleted: keep this device's list, as a list of its own, belonging to no account. */
export function detachDevice(userId: string): void {
	clearBase(userId);
	saveOwner(null);
}

export function forgetDevice(userId: string): void {
	saveTodos([]);
	clearBase(userId);
	saveOwner(null);
}

/** How long a request to Supabase may take before it counts as failed (and frees the sync lock). */
const REQUEST_TIMEOUT_MS = 20_000;

function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
	const own = init?.signal;
	// AbortSignal.any is missing before Safari 17.4: there, keep the caller's signal alone.
	const signal = !own ? timeout : 'any' in AbortSignal ? AbortSignal.any([own, timeout]) : own;
	return fetch(input, { ...init, signal });
}

/** The fallback lock: the end of the queue of syncs in this page. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs `task` while no other sync runs: in any tab where the browser supports Web Locks, and at
 * least in this page where it does not.
 */
export async function withSyncLock<T>(task: () => Promise<T>): Promise<T> {
	const locks = (navigator as Partial<Navigator>).locks;
	if (locks) return locks.request('todo-list.sync', task);
	const run = queue.then(task, task);
	queue = run.catch(() => undefined);
	return run;
}

export interface CloudConfig {
	url: string;
	key: string;
	/** Where the sign-in link returns to: the app's own address. */
	redirectTo: string;
}

/** The Supabase settings baked in at build time, or null when sync is not set up. */
/**
 * The project address the client library expects: `https://<ref>.supabase.co` and nothing after
 * it. The library adds `/auth/v1`, `/rest/v1` and so on itself, so a pasted address that already
 * has a path (such as the `…/rest/v1/` API URL the dashboard shows) would make every request go
 * to a path the server rejects. A dashboard link to the project is turned into its address too.
 * Returns null for something that is not a web address.
 */
export function projectUrl(raw: string): string | null {
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
	const ref = /^\/dashboard\/project\/([a-z0-9]+)/i.exec(url.pathname)?.[1];
	if (url.hostname === 'supabase.com' && ref) return `https://${ref}.supabase.co`;
	return url.origin;
}

export function cloudConfig(): CloudConfig | null {
	const raw = import.meta.env.VITE_SUPABASE_URL?.trim();
	const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
	if (!raw || !key) return null;
	const url = projectUrl(raw);
	if (!url) {
		console.error('Sync is off: VITE_SUPABASE_URL is not a web address.');
		return null;
	}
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
			// A stalled request would otherwise hold the sync lock, and every tab's sync, forever.
			global: { fetch: fetchWithTimeout },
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
		async deleteAccount() {
			const { error } = await (await client).rpc('delete_my_account');
			fail(error);
		},
		async pushKey() {
			// The send-reminders function hands out its public key; no function, no push reminders.
			try {
				const response = await fetchWithTimeout(`${url}/functions/v1/send-reminders`, { headers: { apikey: key } });
				if (!response.ok) return null;
				const { publicKey } = (await response.json()) as { publicKey?: unknown };
				return typeof publicKey === 'string' && publicKey ? publicKey : null;
			} catch {
				return null;
			}
		},
		async savePushDevice(device) {
			const { error } = await (await client).rpc('save_push_subscription', {
				sub_endpoint: device.endpoint,
				sub_p256dh: device.p256dh,
				sub_auth: device.auth,
				sub_time_zone: device.timeZone,
			});
			fail(error);
		},
		async deletePushDevice(endpoint) {
			const { error } = await (await client).rpc('delete_push_subscription', { sub_endpoint: endpoint });
			fail(error);
		},
		async calendarFeed(action) {
			const response = await (await client).rpc('calendar_feed', { feed_action: action });
			fail(response.error);
			const token: unknown = response.data;
			// The calendar-feed function answers this link (supabase/functions/calendar-feed).
			return typeof token === 'string' && token ? `${url}/functions/v1/calendar-feed?token=${token}` : null;
		},
		async listVersions() {
			const { data, error } = await (await client)
				.from('todo_list_versions')
				.select('id, saved_at, todo_count')
				.order('kept_at', { ascending: false })
				.limit(30)
				.overrideTypes<{ id: number; saved_at: string; todo_count: number }[], { merge: false }>();
			fail(error);
			return (data ?? []).map((row) => ({ id: row.id, savedAt: row.saved_at, count: row.todo_count }));
		},
		async loadVersion(id) {
			const { data, error } = await (await client)
				.from('todo_list_versions')
				.select('todos')
				.eq('id', id)
				.single<{ todos: unknown }>();
			fail(error);
			const todos = data?.todos;
			return Array.isArray(todos) ? toTodos(todos) : [];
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
					// A fresh topic each time: a channel being left still owns its old topic.
					.channel(`todo-list:${userId}:${crypto.randomUUID()}`)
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
