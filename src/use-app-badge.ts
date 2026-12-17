import { useEffect } from 'react';

/**
 * Shows `count` on the installed app's icon (the Badging API: Chrome and Edge on Windows, macOS
 * and ChromeOS, and Safari on macOS and iOS), or clears it at zero. Elsewhere it does nothing.
 */
export function useAppBadge(count: number): void {
	useEffect(() => {
		if (!('setAppBadge' in navigator)) return;
		// Not installed or not allowed: the badge is a nicety, so say nothing.
		(count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(() => undefined);
	}, [count]);
}
