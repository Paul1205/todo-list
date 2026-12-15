import { memo, useId, useRef, useState, type ChangeEvent } from 'react';
import { Icon } from './icons';
import { MAX_BACKUP_BYTES, backupFileName, downloadFile, makeBackup, readBackup } from './backup';
import type { PushState, ReminderPermission } from './reminders';
import type { StorageState } from './use-persistent-storage';
import type { Todo } from './todos';

interface BackupPanelProps {
	todos: Todo[];
	today: string;
	/** Replace the list with imported todos (the board offers Undo). */
	onImport: (todos: Todo[], skipped: number) => void;
	announce: (message: string) => void;
	storage: StorageState;
	reminders: {
		enabled: boolean;
		permission: ReminderPermission;
		push: PushState;
		pushError: string | null;
		enable: () => Promise<void>;
		disable: () => void;
	};
}

const STORAGE_TEXT: Record<StorageState, string> = {
	unknown: 'Your todos are saved in this browser only.',
	persisted: 'Your todos are saved in this browser only, and it has agreed not to clear them on its own.',
	'best-effort': 'Your todos are saved in this browser only, which may clear them if it runs low on space. Export a backup now and then.',
	unsupported: 'Your todos are saved in this browser only. Export a backup now and then.',
};

const WHILE_OPEN = 'A summary of what is due once a day, and a reminder at each todo’s time, while the app is open in a tab or installed.';

function reminderHint({ permission, push, pushError }: BackupPanelProps['reminders']): string {
	if (permission === 'unsupported') return 'This browser cannot show notifications.';
	if (permission === 'denied') return 'Notifications are blocked for this site. Allow them in the browser’s site settings, then try again.';
	switch (push) {
		case 'on':
			return 'On this device: a summary of what is due at 9:00, and a reminder at each todo’s time, even when the app is closed.';
		case 'connecting':
			return 'Setting up reminders for when the app is closed…';
		case 'error':
			return `${WHILE_OPEN} Reminders while it is closed could not be set up: ${pushError ?? 'unknown error'}`;
		case 'signed-out':
			return `${WHILE_OPEN} Sign in to sync to get them while it is closed, too.`;
		case 'unsupported':
			return `${WHILE_OPEN} This browser cannot get them while it is closed (on iPhone and iPad, add the app to the Home Screen first).`;
		default:
			return WHILE_OPEN;
	}
}

export const BackupPanel = memo(function BackupPanel({ todos, today, onImport, announce, storage, reminders }: BackupPanelProps) {
	const fileRef = useRef<HTMLInputElement>(null);
	const [error, setError] = useState<string | null>(null);
	const errorId = useId();
	const reminderHintId = useId();
	const headingId = useId();

	const exportTodos = () => {
		downloadFile(backupFileName(today), makeBackup(todos));
		setError(null);
		announce(`Exported ${String(todos.length)} ${todos.length === 1 ? 'todo' : 'todos'}.`);
	};

	const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
		const input = event.currentTarget;
		const file = input.files?.[0];
		// Clear the input, so choosing the same file again still fires a change.
		input.value = '';
		if (!file) return;
		if (file.size > MAX_BACKUP_BYTES) {
			setError('That file is too large to be a backup.');
			return;
		}
		const result = readBackup(await file.text());
		if (!result.ok) {
			setError(result.error);
			return;
		}
		setError(null);
		onImport(result.todos, result.skipped);
	};

	const toggleReminders = async (event: ChangeEvent<HTMLInputElement>) => {
		if (event.currentTarget.checked) await reminders.enable();
		else reminders.disable();
	};

	return (
		<section className="MenuSection" aria-labelledby={headingId}>
			<h2 className="MenuSection-heading" id={headingId}>
				<Icon name="download" width={16} height={16} />
				Backup &amp; reminders
			</h2>
			<div className="MenuSection-body">
				<p className="BackupPanel-text">{STORAGE_TEXT[storage]}</p>
				<div className="BackupPanel-actions">
					<button type="button" className="Button Button--ghost Button--small" onClick={exportTodos} disabled={todos.length === 0}>
						<Icon name="download" width={15} height={15} />
						Export backup
					</button>
					<button
						type="button"
						className="Button Button--ghost Button--small"
						onClick={() => { fileRef.current?.click(); }}
						aria-describedby={error ? errorId : undefined}
					>
						<Icon name="upload" width={15} height={15} />
						Import backup…
					</button>
					<input
						ref={fileRef}
						type="file"
						accept="application/json,.json"
						hidden
						onChange={(event) => { void importFile(event); }}
						aria-label="Backup file"
					/>
				</div>
				{error && <p className="BackupPanel-error" id={errorId} role="alert">{error}</p>}

				<label className="BackupPanel-toggle">
					<input
						type="checkbox"
						className="Checkbox Checkbox--small"
						checked={reminders.enabled}
						disabled={reminders.permission === 'unsupported'}
						onChange={(event) => { void toggleReminders(event); }}
						aria-describedby={reminderHintId}
					/>
					<span>
						<Icon name="bell" width={15} height={15} /> Remind me about due tasks
					</span>
				</label>
				<p className="BackupPanel-hint" id={reminderHintId}>{reminderHint(reminders)}</p>
			</div>
		</section>
	);
});
