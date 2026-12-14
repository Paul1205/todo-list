import { useCallback, useState } from 'react';
import { isSort, type Sort } from './todos';

export const SORT_KEY = 'todo-list.sort';

function readSort(): Sort {
	try {
		const value = localStorage.getItem(SORT_KEY);
		return isSort(value) ? value : 'manual';
	} catch {
		return 'manual';
	}
}

/** The chosen sort order. Unlike the filter, it is a preference, so it is remembered. */
export function useSort(): [Sort, (sort: Sort) => void] {
	const [sort, setSortState] = useState(readSort);
	const setSort = useCallback((next: Sort) => {
		setSortState(next);
		try {
			if (next === 'manual') localStorage.removeItem(SORT_KEY);
			else localStorage.setItem(SORT_KEY, next);
		} catch {
			// Storage unavailable: the choice lasts until reload.
		}
	}, []);
	return [sort, setSort];
}
