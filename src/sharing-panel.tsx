import { useId, useRef, useState } from 'react';
import { Icon } from './icons';
import { MAX_LIST_NAME, type CloudBackend, type InviteAction, type SharedListInfo } from './cloud';

interface SharingPanelProps {
	backend: CloudBackend;
	list: SharedListInfo;
	userId: string;
	announce: (message: string) => void;
	/** The list's name or people changed: fetch the lists again. */
	onChanged: () => Promise<void>;
	/** The user left the list or deleted it: back to their own list, saying so. */
	onGone: (message: string) => void;
}

type Confirm = 'leave' | 'delete' | null;

/** The menu section for the shared list on screen: who is in it, inviting people, renaming, leaving. */
export function SharingPanel({ backend, list, userId, announce, onChanged, onGone }: SharingPanelProps) {
	const headingId = useId();
	const nameId = useId();
	const confirmId = useId();
	const [renaming, setRenaming] = useState(false);
	const [name, setName] = useState(list.name);
	const [link, setLink] = useState<string | null | undefined>(undefined);
	const [busy, setBusy] = useState(false);
	const [confirm, setConfirm] = useState<Confirm>(null);
	const [error, setError] = useState<string | null>(null);
	const renameRef = useRef<HTMLButtonElement>(null);
	const leaveRef = useRef<HTMLButtonElement>(null);
	const deleteRef = useRef<HTMLButtonElement>(null);

	const owner = list.ownerId === userId;
	const others = list.members.filter((member) => member.userId !== userId);
	const heir = others[0];

	const run = async (task: () => Promise<void>) => {
		if (busy) return;
		setBusy(true);
		setError(null);
		try {
			await task();
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : 'Something went wrong.');
		} finally {
			setBusy(false);
		}
	};

	const invite = (action: InviteAction, done?: string) => run(async () => {
		let made = await backend.sharedInvite(list.id, action);
		// The first time, make one if there is none: that is what the person asked for.
		if (action === 'get' && made === null) made = await backend.sharedInvite(list.id, 'new');
		setLink(made);
		if (done) announce(done);
	});

	const copy = async (text: string) => {
		try {
			await navigator.clipboard.writeText(text);
			announce('Invite link copied.');
		} catch {
			announce('Could not copy. Select the link and copy it.');
		}
	};

	const rename = () => run(async () => {
		const trimmed = name.trim();
		if (!trimmed) return;
		await backend.renameSharedList(list.id, trimmed);
		await onChanged();
		setRenaming(false);
		announce(`Renamed the list "${trimmed}".`);
		requestAnimationFrame(() => renameRef.current?.focus());
	});

	return (
		<section className="MenuSection" aria-labelledby={headingId}>
			<h2 className="MenuSection-heading" id={headingId}>
				<Icon name="people" width={16} height={16} />
				Shared list
			</h2>
			<div className="MenuSection-body">
				{renaming ? (
					<form
						className="Lists-new"
						onSubmit={(event) => {
							event.preventDefault();
							void rename();
						}}
					>
						<label className="Lists-label" htmlFor={nameId}>Name</label>
						<input
							id={nameId}
							className="SyncPanel-input"
							value={name}
							maxLength={MAX_LIST_NAME}
							autoFocus
							autoComplete="off"
							onChange={(event) => { setName(event.target.value); }}
						/>
						<div className="BackupPanel-actions">
							<button type="submit" className="Button Button--primary Button--small" aria-disabled={busy || !name.trim()}>Save name</button>
							<button
								type="button"
								className="Button Button--ghost Button--small"
								onClick={() => {
									setRenaming(false);
									setName(list.name);
									requestAnimationFrame(() => renameRef.current?.focus());
								}}
							>
								Cancel
							</button>
						</div>
					</form>
				) : (
					<div className="Sharing-name">
						<p className="BackupPanel-text"><strong>{list.name}</strong></p>
						<button
							ref={renameRef}
							type="button"
							className="Button Button--ghost Button--small"
							onClick={() => {
								setName(list.name);
								setRenaming(true);
							}}
						>
							Rename
						</button>
					</div>
				)}

				<h3 className="Sharing-subheading">People</h3>
				<ul className="Sharing-people">
					{list.members.map((member) => {
						const who = member.email ?? 'Someone';
						return (
							<li key={member.userId} className="Sharing-person">
								<span className="Sharing-email">{who}</span>
								{member.userId === userId && <span className="Sharing-tag">you</span>}
								{member.userId === list.ownerId && <span className="Sharing-tag">owner</span>}
								{owner && member.userId !== userId && (
									<button
										type="button"
										className="IconButton"
										aria-label={`Remove ${who} from the list`}
										title={`Remove ${who}`}
										onClick={() => {
											void run(async () => {
												await backend.removeListMember(list.id, member.userId);
												await onChanged();
												announce(`Removed ${who} from the list.`);
											});
										}}
									>
										<Icon name="x" width={16} height={16} />
									</button>
								)}
							</li>
						);
					})}
				</ul>

				<h3 className="Sharing-subheading">Invite people</h3>
				{link === undefined && (
					<div className="BackupPanel-actions">
						<button type="button" className="Button Button--ghost Button--small" aria-disabled={busy} onClick={() => { void invite('get'); }}>
							<Icon name="link" width={15} height={15} />
							{busy ? 'Getting link…' : 'Get invite link'}
						</button>
					</div>
				)}
				{link === null && (
					<>
						<p className="BackupPanel-text" role="status">Invites are off: the old link no longer works.</p>
						<div className="BackupPanel-actions">
							<button type="button" className="Button Button--ghost Button--small" autoFocus onClick={() => { void invite('new', 'New invite link made.'); }}>
								Make a new link
							</button>
						</div>
					</>
				)}
				{typeof link === 'string' && (
					<>
						<input
							className="SyncPanel-input CalendarPanel-link"
							readOnly
							autoFocus
							value={link}
							aria-label="Invite link"
							onFocus={(event) => { event.currentTarget.select(); }}
						/>
						<p className="BackupPanel-text">
							Send it to people you want in this list. They open it, sign in, and they are in. Anyone with
							the link can join, so make a new one if it reaches the wrong person.
						</p>
						<div className="BackupPanel-actions">
							<button type="button" className="Button Button--ghost Button--small" onClick={() => { void copy(link); }}>Copy link</button>
							<button type="button" className="Button Button--ghost Button--small" onClick={() => { void invite('new', 'New invite link made. The old one no longer works.'); }}>New link</button>
							<button type="button" className="Button Button--ghost Button--small" onClick={() => { void invite('off', 'Invite link turned off.'); }}>Turn off</button>
						</div>
					</>
				)}

				<div className="BackupPanel-actions Sharing-leave">
					<button
						ref={leaveRef}
						type="button"
						className="Button Button--ghost Button--small"
						aria-expanded={confirm === 'leave'}
						onClick={() => { setConfirm('leave'); }}
					>
						Leave list…
					</button>
					{owner && others.length > 0 && (
						<button
							ref={deleteRef}
							type="button"
							className="Button Button--ghost Button--small Button--danger"
							aria-expanded={confirm === 'delete'}
							onClick={() => { setConfirm('delete'); }}
						>
							Delete for everyone…
						</button>
					)}
				</div>
				{confirm && (
					<div className="DangerZone" role="group" aria-labelledby={confirmId}>
						<p className="BackupPanel-text" id={confirmId}>
							{confirm === 'delete'
								? `Delete "${list.name}" and its tasks for everyone in it? This cannot be undone.`
								: others.length === 0
									? `Leave "${list.name}"? Nobody else is in it, so it is deleted with its tasks.`
									: `Leave "${list.name}"? It goes from your lists; someone in it can invite you back.${owner && heir ? ` ${heir.email ?? 'The next person'} becomes its owner.` : ''}`}
						</p>
						<div className="BackupPanel-actions">
							<button
								type="button"
								className="Button Button--danger Button--small"
								onClick={() => {
									void run(async () => {
										if (confirm === 'delete') {
											await backend.deleteSharedList(list.id);
											onGone(`Deleted "${list.name}" for everyone.`);
										} else {
											await backend.leaveSharedList(list.id);
											onGone(`You left "${list.name}".`);
										}
									});
								}}
							>
								{confirm === 'delete' ? 'Delete for everyone' : 'Leave'}
							</button>
							<button
								type="button"
								className="Button Button--ghost Button--small"
								autoFocus
								onClick={() => {
									const back = confirm === 'delete' ? deleteRef : leaveRef;
									setConfirm(null);
									requestAnimationFrame(() => back.current?.focus());
								}}
							>
								Cancel
							</button>
						</div>
					</div>
				)}
				{error && <p className="BackupPanel-error" role="alert">{error}</p>}
			</div>
		</section>
	);
}
