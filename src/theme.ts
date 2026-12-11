import { useCallback, useEffect, useSyncExternalStore } from 'react';

export const THEME_KEY = 'todo-list.theme';

export type Theme = 'light' | 'dark';

const darkQuery = (): MediaQueryList | null =>
	typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function readStoredTheme(): Theme | null {
	try {
		const value = localStorage.getItem(THEME_KEY);
		return value === 'light' || value === 'dark' ? value : null;
	} catch {
		return null;
	}
}

// Listeners are notified when the stored choice or the OS preference changes.
const listeners = new Set<() => void>();
const notify = () => { listeners.forEach((listener) => { listener(); }); };

function subscribe(listener: () => void) {
	listeners.add(listener);
	const query = darkQuery();
	query?.addEventListener('change', notify);
	// Another tab changed the theme.
	const onStorage = (event: StorageEvent) => { if (event.key === THEME_KEY || event.key === null) notify(); };
	window.addEventListener('storage', onStorage);
	return () => {
		listeners.delete(listener);
		query?.removeEventListener('change', notify);
		window.removeEventListener('storage', onStorage);
	};
}

/** The theme in effect: the user's saved choice, else the operating system's preference. */
function getTheme(): Theme {
	return readStoredTheme() ?? (darkQuery()?.matches ? 'dark' : 'light');
}

/**
 * Follows the OS light/dark preference until the user picks a theme, then remembers the pick.
 * The theme is applied as `data-theme` on <html>, which sets CSS `color-scheme`.
 */
export function useTheme(): [Theme, () => void] {
	const theme = useSyncExternalStore(subscribe, getTheme, () => 'light' as const);

	useEffect(() => {
		document.documentElement.dataset.theme = theme;
	}, [theme]);

	const toggle = useCallback(() => {
		try {
			localStorage.setItem(THEME_KEY, getTheme() === 'dark' ? 'light' : 'dark');
		} catch {
			// Storage unavailable: nothing to remember the choice in, so it cannot change.
		}
		notify();
	}, []);

	return [theme, toggle];
}
