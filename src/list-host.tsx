import { useCallback, useState } from 'react';
import { Board } from './board';
import { loadCurrentList, readSavedListIds, saveCurrentList, type CloudBackend } from './cloud';

interface Shown {
	/** The shared list on screen, or null for the user's own. */
	listId: string | null;
	notice: string | null;
	focus: boolean;
}

/** The list last open, if this device still has it. */
function firstList(cloud: CloudBackend | null): string | null {
	if (!cloud) return null;
	const listId = loadCurrentList();
	return listId !== null && readSavedListIds().includes(listId) ? listId : null;
}

/** Shows one list at a time: the user's own, or one of the shared lists they are in. */
export function ListHost({ cloud }: { cloud: CloudBackend | null }) {
	const [shown, setShown] = useState<Shown>(() => ({ listId: firstList(cloud), notice: null, focus: false }));
	const switchList = useCallback((listId: string | null, options: { notice?: string; focus?: boolean } = {}) => {
		saveCurrentList(listId);
		setShown({ listId, notice: options.notice ?? null, focus: options.focus ?? false });
	}, []);

	// A new board for each list: its view, search and undo belong to the list.
	return <Board key={shown.listId ?? 'own'} cloud={cloud} listId={shown.listId} switchList={switchList} notice={shown.notice} focusTitle={shown.focus} />;
}
