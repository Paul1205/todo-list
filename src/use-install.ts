import { useEffect, useState } from 'react';

/** Chrome's install prompt (not in TypeScript's DOM types: it is not a standard). */
interface InstallPromptEvent extends Event {
	prompt(): Promise<void>;
	userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState =
	/** Opened as the installed app. */
	| 'installed'
	/** The browser offered its install prompt: the button shows it. */
	| 'prompt'
	/** iPhone and iPad install only from Safari's Share menu, which a page cannot open. */
	| 'ios'
	/** No prompt (yet): another browser, or Chrome has not offered it. The browser's menu still can. */
	| 'manual';

// Chrome may fire the event before the app has rendered, so listen from the moment this loads.
let saved: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
	window.addEventListener('beforeinstallprompt', (event) => {
		// Keep it for the button rather than letting Chrome show its own bar at a random moment.
		event.preventDefault();
		saved = event as InstallPromptEvent;
		for (const listener of listeners) listener();
	});
	window.addEventListener('appinstalled', () => {
		saved = null;
		for (const listener of listeners) listener();
	});
}

function standalone(): boolean {
	const media = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
	return media || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** iPhone, iPad, and iPads that call themselves a Mac (they have a touch screen). */
export function isIos(userAgent: string, touchPoints: number): boolean {
	return /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && touchPoints > 1);
}

function current(installedNow: boolean): InstallState {
	if (installedNow || standalone()) return 'installed';
	if (saved) return 'prompt';
	return isIos(navigator.userAgent, navigator.maxTouchPoints) ? 'ios' : 'manual';
}

/** Whether and how the app can be installed, and a function that shows the browser's prompt. */
export function useInstall(): { state: InstallState; install: () => Promise<boolean> } {
	const [installed, setInstalled] = useState(false);
	const [, setVersion] = useState(0);

	useEffect(() => {
		const update = () => { setVersion((version) => version + 1); };
		const onInstalled = () => { setInstalled(true); };
		listeners.add(update);
		window.addEventListener('appinstalled', onInstalled);
		return () => {
			listeners.delete(update);
			window.removeEventListener('appinstalled', onInstalled);
		};
	}, []);

	const install = async () => {
		const event = saved;
		if (!event) return false;
		// A prompt can be shown only once.
		saved = null;
		await event.prompt();
		const { outcome } = await event.userChoice;
		setVersion((version) => version + 1);
		return outcome === 'accepted';
	};

	return { state: current(installed), install };
}
