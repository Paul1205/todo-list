import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch } from 'react';
import { detachDevice, forgetDevice, isListGone, syncDevice, syncOtherLists, syncSharedDevice, withSyncLock, type CloudBackend, type CloudUser } from './cloud';
import { sameTodos } from './merge';
import { readSavedTodos, type Todo, type TodoAction } from './todos';
import { deviceEndpoint } from './push';
import { PUSH_KEY } from './reminders';

/** How long to wait after the last change before saving, so typing or dragging sends one request. */
export const SYNC_DELAY_MS = 600;

/** Written when a tab signs out, so the other tabs stop syncing at once. */
export const SIGNED_OUT_KEY = 'todo-list.signed-out';

export type SyncStatus =
	/** Not signed in. */
	| 'idle'
	/** A change is waiting to be sent, or a request is out. */
	| 'syncing'
	| 'synced'
	| 'offline'
	| 'error';

export interface CloudSync {
	/** undefined while checking for a saved session. */
	user: CloudUser | null | undefined;
	status: SyncStatus;
	/** Why the last sync failed, when status is 'error'. */
	error: string | null;
	/** Something to tell a signed-out user, e.g. that the account was deleted on another device. */
	notice: string | null;
	sendSignInEmail: (email: string) => Promise<void>;
	verifyCode: (email: string, code: string) => Promise<void>;
	/** Saves pending changes, signs out and clears the list from this device. Throws if it cannot save. */
	signOut: () => Promise<void>;
	/** Deletes the account and its saved list, then signs out; this device keeps its list. Throws if it fails. */
	deleteAccount: () => Promise<void>;
	syncNow: () => void;
}

/** What the database says when a device saves to an account deleted elsewhere (see supabase/schema.sql). */
const ACCOUNT_DELETED = /account was deleted/i;

function messageOf(error: unknown): string {
	return error instanceof Error && error.message ? error.message : 'Something went wrong.';
}

/**
 * Keeps the list in step with the signed-in user's list on the server. The list on this device
 * stays the one the app works with, so everything still works offline; changes are merged both
 * ways whenever there is a connection.
 */
/** This device no longer gets push reminders for the account. */
function forgetPush(): void {
	try {
		localStorage.removeItem(PUSH_KEY);
	} catch {
		// Storage unavailable.
	}
}

/** Which list a board shows: a shared list's id, or null for the user's own. */
export interface SyncOptions {
	listId: string | null;
	/** Called when the user turns out to be no longer in the shared list on screen. */
	onListGone?: (listId: string) => void;
}

/** Who was last signed in, per backend: a board for another list starts from it rather than from "checking". */
const lastUser = new WeakMap<CloudBackend, CloudUser | null>();

export function useCloudSync(backend: CloudBackend | null, todos: Todo[], dispatch: Dispatch<TodoAction>, { listId, onListGone }: SyncOptions = { listId: null }): CloudSync {
	const [user, setUser] = useState<CloudUser | null | undefined>(() => (backend ? lastUser.get(backend) : null));
	useEffect(() => {
		if (backend && user !== undefined) lastUser.set(backend, user);
	}, [backend, user]);
	const [status, setStatus] = useState<SyncStatus>('idle');
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);

	const todosRef = useRef(todos);
	useLayoutEffect(() => {
		todosRef.current = todos;
	}, [todos]);
	const userRef = useRef<CloudUser | null>(null);
	useLayoutEffect(() => {
		userRef.current = user ?? null;
	}, [user]);
	/** The list this tab and the server last agreed on, or null before the first sync. */
	const agreed = useRef<Todo[] | null>(null);
	/** The same, for rendering, with whose list it is. */
	const [agreedList, setAgreedList] = useState<{ userId: string; todos: Todo[] } | null>(null);
	const running = useRef<Promise<boolean> | null>(null);
	const again = useRef(false);
	const goneRef = useRef(onListGone);
	useLayoutEffect(() => {
		goneRef.current = onListGone;
	}, [onListGone]);

	const syncOnce = useCallback(async (userId: string) => {
		if (!backend) return;
		const result = await withSyncLock(async () => {
			const synced = listId === null
				? await syncDevice(backend, userId, todosRef.current)
				: await syncSharedDevice(backend, userId, listId, todosRef.current);
			// Then whatever is still waiting in the other lists, e.g. changed just before switching.
			if (synced) await syncOtherLists(backend, userId, listId);
			return synced;
		});
		if (!result || userRef.current?.id !== userId) return;
		agreed.current = result.agreed;
		setAgreedList({ userId, todos: result.agreed });
		// Always dispatch: the reducer merges against the newest state (which may be ahead of
		// todosRef) and keeps the same list when nothing changed.
		if (result.replacedOtherAccount) dispatch({ type: 'replace', todos: result.list });
		else dispatch({ type: 'merge', base: result.before, todos: result.list });
	}, [backend, dispatch, listId]);

	/** Syncs now, or once more after the sync in progress. Resolves to whether it worked. */
	const sync = useCallback((): Promise<boolean> => {
		if (!backend || !userRef.current) return Promise.resolve(false);
		if (running.current) {
			again.current = true;
			return running.current;
		}
		setStatus('syncing');
		again.current = false;
		const takeAgain = () => {
			const requested = again.current;
			again.current = false;
			return requested;
		};
		const run = async () => {
			try {
				do {
					// Whoever is signed in now: the user may have changed since this run started.
					const userId = userRef.current?.id;
					if (!userId) return false;
					await syncOnce(userId);
				} while (takeAgain());
				setStatus('synced');
				setError(null);
				return true;
			} catch (caught) {
				if (listId !== null && isListGone(caught)) {
					setStatus('idle');
					goneRef.current?.(listId);
					return false;
				}
				const gone = userRef.current;
				if (gone && ACCOUNT_DELETED.test(messageOf(caught))) {
					// Deleted on another device: nothing here can be saved to it any more. Keep the list
					// as this device's own and sign out, rather than fail on every change from now on.
					userRef.current = null;
					detachDevice(gone.id);
					forgetPush();
					void backend.signOut().catch(() => undefined);
					setUser(null);
					setStatus('idle');
					setError(null);
					setNotice('Your account was deleted on another device, so this device stopped syncing. Its list is still here.');
					return false;
				}
				if (navigator.onLine) {
					setStatus('error');
					setError(messageOf(caught));
				} else {
					setStatus('offline');
					setError(null);
				}
				return false;
			} finally {
				running.current = null;
			}
		};
		running.current = run();
		return running.current;
	}, [backend, syncOnce, listId]);

	// Who is signed in, now and as it changes (including a sign-in link opened in this tab).
	useEffect(() => {
		if (!backend) return;
		let active = true;
		backend.getUser().then(
			(found) => { if (active) setUser(found); },
			() => { if (active) setUser(null); },
		);
		const stop = backend.onUserChange((changed) => { setUser(changed); });
		return () => {
			active = false;
			stop();
		};
	}, [backend]);

	const userId = user?.id ?? null;

	// While signed in: sync now, whenever the server's list changes, and on coming back online
	// or back to the tab.
	useEffect(() => {
		agreed.current = null;
		if (!backend || !userId) return;
		void sync();
		const stop = listId === null
			? backend.subscribe(userId, () => { void sync(); })
			: backend.subscribeShared(listId, () => { void sync(); });
		const onOnline = () => { void sync(); };
		const onVisible = () => { if (document.visibilityState === 'visible') void sync(); };
		window.addEventListener('online', onOnline);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			stop();
			window.removeEventListener('online', onOnline);
			document.removeEventListener('visibilitychange', onVisible);
		};
	}, [backend, userId, sync, listId]);

	// Send local changes shortly after they stop.
	useEffect(() => {
		if (!backend || !userId) return;
		if (agreed.current && sameTodos(todos, agreed.current)) return;
		const timer = window.setTimeout(() => {
			if (agreed.current && sameTodos(todosRef.current, agreed.current)) return;
			void sync();
		}, SYNC_DELAY_MS);
		return () => { window.clearTimeout(timer); };
	}, [todos, backend, userId, sync]);

	// Another tab signed this user out: stop syncing here too. That tab also cleared the list,
	// which reaches this one through the usual storage event.
	useEffect(() => {
		const onStorage = (event: StorageEvent) => {
			if (event.key !== SIGNED_OUT_KEY || event.newValue === null) return;
			if (event.newValue === userRef.current?.id) {
				userRef.current = null;
				setUser(null);
			}
		};
		window.addEventListener('storage', onStorage);
		return () => { window.removeEventListener('storage', onStorage); };
	}, []);

	const sendSignInEmail = useCallback(async (email: string) => {
		if (!backend) return;
		setNotice(null);
		await backend.sendSignInEmail(email);
	}, [backend]);

	const verifyCode = useCallback(async (email: string, code: string) => {
		if (!backend) return;
		await backend.verifyCode(email, code);
		// Do not wait for the auth event: it can lag behind.
		const signedIn = await backend.getUser();
		if (signedIn) setUser(signedIn);
	}, [backend]);

	const signOut = useCallback(async () => {
		const current = userRef.current;
		if (!backend || !current) return;
		const failed = 'Your latest changes could not be saved, so you are still signed in. Check your connection and try again.';
		// Holding the lock, so no tab syncs in between: save until the saved list is exactly what
		// the server has, then clear it in the same step, so a change made meanwhile in another tab
		// is either saved or blocks the sign-out, never dropped.
		const signOutError = await withSyncLock(async () => {
			// Shared lists first: changes still waiting in them must reach the server too.
			try {
				if (listId !== null) await syncSharedDevice(backend, current.id, listId, todosRef.current).catch((caught: unknown) => {
					if (!isListGone(caught)) throw caught;
				});
				await syncOtherLists(backend, current.id, null, true);
			} catch {
				throw new Error(failed);
			}
			let cleared = false;
			for (let attempt = 0; attempt < 3 && !cleared; attempt++) {
				let result;
				try {
					// The list on screen may be a shared one: the user's own is then only in storage.
					result = await syncDevice(backend, current.id, listId === null ? todosRef.current : []);
				} catch {
					throw new Error(failed);
				}
				if (result && !sameTodos(readSavedTodos() ?? (listId === null ? todosRef.current : []), result.agreed)) continue;
				userRef.current = null;
				forgetDevice(current.id);
				cleared = true;
			}
			if (!cleared) throw new Error(failed);
			// This device should no longer get the account's reminders.
			try {
				const endpoint = await deviceEndpoint();
				if (endpoint) await backend.deletePushDevice(endpoint);
			} catch {
				// The server forgets it once its push service says it is gone; nothing to tell here.
			}
			forgetPush();
			try {
				await backend.signOut();
				return null;
			} catch (caught) {
				return caught;
			}
		});
		dispatch({ type: 'replace', todos: [] });
		if (signOutError !== null) {
			// The list is safe in the account and gone from this device, but the session is still
			// here: stay signed in (the list comes back with the next sync) and say so.
			userRef.current = current;
			void sync();
			throw new Error(`Your list is saved, but signing out failed: ${messageOf(signOutError)} Try again.`);
		}
		try {
			localStorage.setItem(SIGNED_OUT_KEY, current.id);
			localStorage.removeItem(SIGNED_OUT_KEY);
		} catch {
			// Other tabs find out from the auth library instead.
		}
		setUser(null);
	}, [backend, sync, dispatch, listId]);

	const deleteAccount = useCallback(async () => {
		const current = userRef.current;
		if (!backend || !current) return;
		// Holding the lock, so no sync puts the list back in between. If the request fails, nothing
		// changed and the error says why.
		await withSyncLock(async () => {
			await backend.deleteAccount();
			userRef.current = null;
			detachDevice(current.id);
			forgetPush();
		});
		try {
			// The session belongs to an account that no longer exists: forget it here.
			await backend.signOut();
		} catch {
			// Nothing to do: the account is gone either way, and the session dies with it.
		}
		try {
			localStorage.setItem(SIGNED_OUT_KEY, current.id);
			localStorage.removeItem(SIGNED_OUT_KEY);
		} catch {
			// Other tabs find out when their next sync is refused.
		}
		setUser(null);
	}, [backend]);

	const syncNow = useCallback(() => { void sync(); }, [sync]);

	// A change waiting for its delay counts as syncing, so the status never says "saved" early.
	const agreedHere = agreedList?.userId === userId ? agreedList.todos : null;
	const pending = status === 'synced' && agreedHere !== null && !sameTodos(todos, agreedHere);
	const shown: SyncStatus = userId === null ? 'idle' : pending ? 'syncing' : status;

	return {
		user,
		status: shown,
		error: shown === 'error' ? error : null,
		notice: userId === null ? notice : null,
		sendSignInEmail,
		verifyCode,
		signOut,
		deleteAccount,
		syncNow,
	};
}

/** What the menu button says about sync, for its name and status dot. */
export function syncSummary(cloud: Pick<CloudSync, 'user' | 'status'>): { label: string; dot?: SyncStatus } {
	if (!cloud.user) return { label: 'Sync and backup' };
	const words: Record<SyncStatus, string> = {
		idle: 'signed in',
		syncing: 'saving',
		synced: 'all changes saved',
		offline: 'offline',
		error: 'sync failed',
	};
	return { label: `Sync and backup, ${words[cloud.status]}`, dot: cloud.status };
}
