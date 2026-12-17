import { useCallback, useEffect, useState } from 'react';
import { loadSharedLists, saveSharedLists, type CloudBackend, type SharedListInfo } from './cloud';

const INVITE_KEY = 'todo-list.invite';

/** An invite opened before signing in waits here (for this tab) until the person signs in. */
export function loadPendingInvite(): string | null {
	try {
		return sessionStorage.getItem(INVITE_KEY);
	} catch {
		return null;
	}
}

export function savePendingInvite(invite: string | null): void {
	try {
		if (invite === null) sessionStorage.removeItem(INVITE_KEY);
		else sessionStorage.setItem(INVITE_KEY, invite);
	} catch {
		// Without storage the invite lasts as long as the page.
	}
}

export interface SharedLists {
	/** The user's shared lists: from this device until the server answers, then the server's. */
	lists: SharedListInfo[];
	/** The server's answer, once there is one: what tells that a list is gone. */
	fresh: SharedListInfo[] | null;
	/** Asks the server again, e.g. after making or joining a list. */
	refresh: () => Promise<void>;
}

/** The shared lists the signed-in user is in, kept on this device so they show offline too. */
export function useSharedLists(backend: CloudBackend | null, userId: string | null | undefined): SharedLists {
	const [state, setState] = useState<{ userId: string | null; lists: SharedListInfo[]; fresh: SharedListInfo[] | null }>(() => ({
		userId: userId ?? null,
		lists: userId ? loadSharedLists(userId) : [],
		fresh: null,
	}));
	// Signed in or out since: start again from what this device has.
	const current = userId ?? null;
	const shown = state.userId === current ? state : { userId: current, lists: current ? loadSharedLists(current) : [], fresh: null };
	if (shown !== state) setState(shown);

	const refresh = useCallback((): Promise<void> => {
		if (!backend || !userId) return Promise.resolve();
		return backend.listSharedLists().then(
			(lists) => {
				saveSharedLists(userId, lists);
				setState((before) => (before.userId === userId ? { userId, lists, fresh: lists } : before));
			},
			() => {
				// Offline, or the server is unreachable: keep what this device has.
			},
		);
	}, [backend, userId]);

	useEffect(() => {
		if (!backend || !userId) return;
		void refresh();
		const onOnline = () => { void refresh(); };
		const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
		window.addEventListener('online', onOnline);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			window.removeEventListener('online', onOnline);
			document.removeEventListener('visibilitychange', onVisible);
		};
	}, [backend, userId, refresh]);

	return { lists: shown.lists, fresh: shown.fresh, refresh };
}
