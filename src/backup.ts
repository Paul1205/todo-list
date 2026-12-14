import { toSaved, toTodos, type Todo } from './todos';

/** Identifies a backup file made by this app; `version` changes only if the format breaks. */
export const BACKUP_FORMAT = 'todo-list';
export const BACKUP_VERSION = 1;
/** Far above any real list (a 5,000-todo backup is under 1 MB), small enough to read safely. */
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

export function makeBackup(todos: Todo[], now = new Date()): string {
	return JSON.stringify(
		{ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), todos: todos.map(toSaved) },
		null,
		2,
	);
}

export function backupFileName(today: string): string {
	return `todo-list-${today}.json`;
}

export type ImportResult = { ok: true; todos: Todo[]; skipped: number } | { ok: false; error: string };

/**
 * The todos in a backup file. Accepts this app's backups, and a bare array of todos (what
 * localStorage holds). Malformed entries are skipped and counted rather than failing the whole
 * import; a file with nothing usable in it is refused, so an import never empties the list.
 */
export function readBackup(text: string): ImportResult {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { ok: false, error: 'That file is not a backup: it is not valid JSON.' };
	}
	let entries: unknown;
	if (Array.isArray(parsed)) {
		entries = parsed;
	} else if (typeof parsed === 'object' && parsed !== null && (parsed as { format?: unknown }).format === BACKUP_FORMAT) {
		const backup = parsed as { version?: unknown; todos?: unknown };
		if (typeof backup.version !== 'number' || backup.version > BACKUP_VERSION) {
			return { ok: false, error: 'That backup was made by a newer version of this app. Reload to update, then try again.' };
		}
		entries = backup.todos;
	} else {
		return { ok: false, error: 'That file is not a to-do list backup.' };
	}
	if (!Array.isArray(entries)) return { ok: false, error: 'That backup has no todos in it.' };
	const todos = toTodos(entries);
	if (todos.length === 0) {
		return { ok: false, error: entries.length === 0 ? 'That backup is empty.' : 'None of the todos in that backup could be read.' };
	}
	return { ok: true, todos, skipped: entries.length - todos.length };
}

/** Saves text as a file through the browser's download. */
export function downloadFile(name: string, text: string): void {
	const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	// Revoking straight away can cancel the download in some browsers.
	window.setTimeout(() => { URL.revokeObjectURL(url); }, 10_000);
}
