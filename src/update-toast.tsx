import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Icon } from './icons';

/** How often an open app checks for a new version. A page load always checks as well. */
const UPDATE_CHECK_MS = 60 * 60 * 1000;
const OFFLINE_READY_MS = 5000;

/**
 * Registers the service worker that makes the app work offline. When a new version has been
 * downloaded it waits, and this asks before reloading, so nothing is swapped out from under an
 * open edit. The first time the app is cached, it says once that it now works offline.
 */
export function UpdateToast() {
	const {
		needRefresh: [needRefresh, setNeedRefresh],
		offlineReady: [offlineReady, setOfflineReady],
		updateServiceWorker,
	} = useRegisterSW({
		onRegisteredSW(_url, registration) {
			if (!registration) return;
			window.setInterval(() => {
				// Skip while offline or hidden: the check would fail, or nobody would see the prompt.
				if (navigator.onLine && document.visibilityState === 'visible') void registration.update();
			}, UPDATE_CHECK_MS);
		},
	});

	useEffect(() => {
		if (!offlineReady) return;
		const timer = window.setTimeout(() => { setOfflineReady(false); }, OFFLINE_READY_MS);
		return () => { window.clearTimeout(timer); };
	}, [offlineReady, setOfflineReady]);

	const message = needRefresh ? 'A new version is available.' : offlineReady ? 'Ready to work offline.' : null;
	const close = () => {
		setNeedRefresh(false);
		setOfflineReady(false);
	};

	return (
		<div className="ToastRegion ToastRegion--top" role="status" aria-live="polite">
			{message && (
				<div className="Toast" key={message}>
					<span className="Toast-message">{message}</span>
					{needRefresh && (
						<button type="button" className="Toast-undo" onClick={() => { void updateServiceWorker(true); }}>
							Reload
						</button>
					)}
					<button type="button" className="Toast-close" aria-label="Dismiss" onClick={close}>
						<Icon name="x" width={14} height={14} />
					</button>
				</div>
			)}
		</div>
	);
}
