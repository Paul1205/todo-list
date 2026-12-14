import { useEffect, useState } from 'react';

export type StorageState = 'unknown' | 'persisted' | 'best-effort' | 'unsupported';

/** navigator.storage is missing on insecure (http) origins and in older browsers, whatever the types say. */
function storageManager(): StorageManager | undefined {
	return (navigator as { storage?: StorageManager }).storage;
}

/**
 * Asks the browser not to clear this site's storage on its own (e.g. when the disk is low, or
 * Safari's 7-day rule). Asked only once there is something to keep. Chrome decides silently,
 * Firefox may ask the user; a browser can say no, which the backup section then points out.
 */
export function usePersistentStorage(hasData: boolean): StorageState {
	const [state, setState] = useState<StorageState>(() =>
		typeof storageManager()?.persist === 'function' ? 'unknown' : 'unsupported',
	);

	useEffect(() => {
		const manager = storageManager();
		if (!manager || state === 'unsupported' || state === 'persisted') return;
		const run = { cancelled: false };
		void (async () => {
			let next: StorageState;
			try {
				let persisted = await manager.persisted();
				if (!persisted && hasData) persisted = await manager.persist();
				next = persisted ? 'persisted' : 'best-effort';
			} catch {
				next = 'best-effort';
			}
			if (!run.cancelled) setState(next);
		})();
		return () => { run.cancelled = true; };
	}, [hasData, state]);

	return state;
}
