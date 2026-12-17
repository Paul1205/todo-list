import { memo, useId, useRef, useState } from 'react';
import { Icon } from './icons';
import type { CloudBackend, ListVersion } from './cloud';
import type { Todo } from './todos';

type State =
	/** Not asked yet: nothing is fetched until the person wants to see them. */
	| { name: 'idle' }
	| { name: 'busy' }
	| { name: 'shown'; versions: ListVersion[] };

const dayTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const timeOnly = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** "Today, 14:05" or "Dec 16, 14:05". */
function versionLabel(savedAt: string, now = new Date()): string {
	const date = new Date(savedAt);
	return date.toDateString() === now.toDateString() ? `Today, ${timeOnly.format(date)}` : dayTime.format(date);
}

interface VersionsPanelProps {
	backend: CloudBackend;
	/** Replaces the list with an earlier version's todos (with Undo). */
	restore: (todos: Todo[], label: string) => void;
}

/**
 * Earlier versions of the list, kept by the server: a way back from a mistake that already
 * reached every device. Shown to signed-in users.
 */
export const VersionsPanel = memo(function VersionsPanel({ backend, restore }: VersionsPanelProps) {
	const headingId = useId();
	const [state, setState] = useState<State>({ name: 'idle' });
	const [error, setError] = useState<string | null>(null);
	const [restoring, setRestoring] = useState<number | null>(null);
	const listRef = useRef<HTMLUListElement>(null);

	const show = async () => {
		setState({ name: 'busy' });
		setError(null);
		try {
			setState({ name: 'shown', versions: await backend.listVersions() });
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : 'Something went wrong.');
			setState({ name: 'idle' });
		}
	};

	const pick = async (version: ListVersion) => {
		setRestoring(version.id);
		setError(null);
		try {
			restore(await backend.loadVersion(version.id), versionLabel(version.savedAt));
			// Close the menu, so the restored list and its Undo are not hidden behind it. Focus goes
			// back to the menu button.
			const menu = listRef.current?.closest<HTMLElement>('[popover]');
			if (menu?.matches(':popover-open')) menu.hidePopover();
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : 'Something went wrong.');
		} finally {
			setRestoring(null);
		}
	};

	return (
		<section className="MenuSection" aria-labelledby={headingId}>
			<h2 className="MenuSection-heading" id={headingId}>
				<Icon name="history" width={16} height={16} />
				Earlier versions
			</h2>
			<div className="MenuSection-body">
				<p className="BackupPanel-text">
					Put the whole list back as it was earlier, on every device. Versions are kept as the list
					changes, the last 30 for up to 60 days.
				</p>
				{state.name !== 'shown' ? (
					<div className="BackupPanel-actions">
						<button
							type="button"
							className="Button Button--ghost Button--small"
							aria-disabled={state.name === 'busy'}
							onClick={() => { if (state.name !== 'busy') void show(); }}
						>
							<Icon name="history" width={15} height={15} />
							{state.name === 'busy' ? 'Loading…' : 'Show earlier versions'}
						</button>
					</div>
				) : state.versions.length === 0 ? (
					<p className="BackupPanel-hint" role="status">No earlier versions yet. They are kept once the list changes.</p>
				) : (
					<ul className="Versions" ref={listRef} aria-label="Earlier versions">
						{state.versions.map((version, index) => {
							const label = versionLabel(version.savedAt);
							return (
								<li key={version.id} className="Versions-item">
									<span className="Versions-when">
										{label}
										<span className="Versions-count">{version.count} {version.count === 1 ? 'task' : 'tasks'}</span>
									</span>
									<button
										type="button"
										className="Button Button--ghost Button--small"
										aria-label={`Restore the list as it was ${label.startsWith('Today') ? label.toLowerCase() : `on ${label}`}, ${String(version.count)} tasks`}
										aria-disabled={restoring !== null}
										// The first one gets focus when the list appears, in place of the button that showed it.
										autoFocus={index === 0}
										onClick={() => { if (restoring === null) void pick(version); }}
									>
										{restoring === version.id ? 'Restoring…' : 'Restore'}
									</button>
								</li>
							);
						})}
					</ul>
				)}
				{error && <p className="BackupPanel-error" role="alert">{error}</p>}
			</div>
		</section>
	);
});
