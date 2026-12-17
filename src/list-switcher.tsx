import { useId, useState, type RefObject } from 'react';
import { AppMenu } from './app-menu';
import { Icon } from './icons';
import { MAX_LIST_NAME, type SharedListInfo } from './cloud';

/** The user's own list, as the switcher names it. */
export const OWN_LIST = 'My list';

function people(count: number): string {
	return count === 1 ? 'Just you' : `${String(count)} people`;
}

interface ListSwitcherProps {
	/** The name of the list on screen. */
	name: string;
	lists: SharedListInfo[];
	/** The shared list on screen, or null for the user's own. */
	currentId: string | null;
	buttonRef: RefObject<HTMLButtonElement | null>;
	onSwitch: (listId: string | null) => void;
	/** Makes a shared list and opens it. Throws, with a message to show, if it cannot. */
	onCreate: (name: string) => Promise<void>;
}

/**
 * The list's name in the header, as a button that switches between the user's own list and the
 * shared lists they are in, and makes new shared lists. Shown to signed-in users.
 */
export function ListSwitcher({ name, lists, currentId, buttonRef, onSwitch, onCreate }: ListSwitcherProps) {
	const headingId = useId();
	const nameId = useId();
	const [creating, setCreating] = useState(false);
	const [newName, setNewName] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const create = async () => {
		const trimmed = newName.trim();
		if (!trimmed || busy) return;
		setBusy(true);
		setError(null);
		try {
			await onCreate(trimmed);
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : 'Something went wrong.');
			setBusy(false);
		}
	};

	const item = (id: string | null, label: string, detail: string) => (
		<li key={id ?? 'own'}>
			<button
				type="button"
				className="Lists-item"
				aria-current={id === currentId ? 'true' : undefined}
				onClick={() => { if (id !== currentId) onSwitch(id); }}
			>
				<span className="Lists-name">{label}</span>
				<span className="Lists-detail">{detail}</span>
				{id === currentId && <Icon name="check" width={16} height={16} className="Lists-check" />}
			</button>
		</li>
	);

	return (
		<AppMenu label={`${name}, switch list`} title="Lists" icon="people" text={name} align="start" buttonRef={buttonRef}>
			<section className="MenuSection" aria-labelledby={headingId}>
				<h2 className="MenuSection-heading" id={headingId}>
					<Icon name="people" width={16} height={16} />
					Lists
				</h2>
				<div className="MenuSection-body">
					<ul className="Lists">
						{item(null, OWN_LIST, 'Only you')}
						{lists.map((list) => item(list.id, list.name, people(list.members.length)))}
					</ul>
					{creating ? (
						<form
							className="Lists-new"
							onSubmit={(event) => {
								event.preventDefault();
								void create();
							}}
						>
							<label className="Lists-label" htmlFor={nameId}>Name of the shared list</label>
							<input
								id={nameId}
								className="SyncPanel-input"
								value={newName}
								maxLength={MAX_LIST_NAME}
								autoFocus
								autoComplete="off"
								placeholder="Groceries, Trip, Home…"
								onChange={(event) => { setNewName(event.target.value); }}
								onKeyDown={(event) => {
									// Esc leaves the form, not the whole menu.
									if (event.key !== 'Escape') return;
									event.preventDefault();
									event.stopPropagation();
									setCreating(false);
								}}
							/>
							<div className="BackupPanel-actions">
								<button type="submit" className="Button Button--primary Button--small" aria-disabled={busy || !newName.trim()}>
									{busy ? 'Making it…' : 'Make shared list'}
								</button>
								<button
									type="button"
									className="Button Button--ghost Button--small"
									onClick={() => {
										setCreating(false);
										setError(null);
									}}
								>
									Cancel
								</button>
							</div>
						</form>
					) : (
						<div className="BackupPanel-actions">
							<button type="button" className="Button Button--ghost Button--small" onClick={() => { setCreating(true); }}>
								<Icon name="plus" width={15} height={15} />
								New shared list
							</button>
						</div>
					)}
					{error && <p className="BackupPanel-error" role="alert">{error}</p>}
					<p className="BackupPanel-text">
						Everyone in a shared list sees it and can change it. Invite people from the menu at the top
						right once it is open.
					</p>
				</div>
			</section>
		</AppMenu>
	);
}
