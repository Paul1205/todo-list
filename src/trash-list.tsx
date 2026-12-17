import { memo, useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icons';
import { dateFromISO, describeDue, todayISO } from './dates';
import { TRASH_DAYS, type Todo } from './todos';

interface TrashListProps {
	/** The deleted todos, most recently deleted first. */
	todos: Todo[];
	today: string;
	restore: (ids: string[]) => void;
	/** Delete for good. */
	purge: (ids: string[]) => void;
	close: () => void;
}

/** Recently deleted: what was deleted in the last TRASH_DAYS days, to put back or delete for good. */
export const TrashList = memo(function TrashList({ todos, today, restore, purge, close }: TrashListProps) {
	const headingId = useId();
	const headingRef = useRef<HTMLHeadingElement>(null);
	const emptyButtonRef = useRef<HTMLButtonElement>(null);
	const [confirming, setConfirming] = useState(false);

	// Opening the view moves focus to it, so keyboard and screen-reader users land in it.
	useEffect(() => { headingRef.current?.focus(); }, []);

	const now = dateFromISO(today);
	/** "today", "yesterday" or "on Dec 14". */
	const deletedOn = (todo: Todo) => {
		if (todo.deletedAt === null) return '';
		const label = describeDue(todayISO(new Date(todo.deletedAt)), now).label;
		return label === 'Today' || label === 'Yesterday' ? label.toLowerCase() : `on ${label}`;
	};

	/** Focus the row that takes this one's place, or the heading when none is left. */
	const focusAfter = (index: number) => {
		const rows = document.querySelectorAll<HTMLElement>('.TrashItem');
		const target = rows[index + 1] ?? rows[index - 1];
		(target?.querySelector('button') ?? headingRef.current)?.focus();
	};

	return (
		<section className="Trash" aria-labelledby={headingId}>
			<div className="Trash-header">
				<h2 className="Trash-title" id={headingId} ref={headingRef} tabIndex={-1}>
					<Icon name="trash" width={17} height={17} />
					Recently deleted
				</h2>
				<button type="button" className="Button Button--ghost Button--small" onClick={close}>
					Back to list
				</button>
			</div>
			<p className="Trash-text">Deleted tasks stay here for {TRASH_DAYS} days, then go for good.</p>
			{todos.length === 0 ? (
				<p className="TodoEmpty">Nothing deleted.</p>
			) : (
				<>
					<ul className="TrashList">
						{todos.map((todo, index) => (
							<li key={todo.id} className="TrashItem">
								<div className="TrashItem-body">
									<span className="TrashItem-text">{todo.text}</span>
									<span className="TrashItem-meta">Deleted {deletedOn(todo)}</span>
								</div>
								<button
									type="button"
									className="Button Button--ghost Button--small"
									aria-label={`Restore "${todo.text}"`}
									onClick={() => {
										focusAfter(index);
										restore([todo.id]);
									}}
								>
									<Icon name="restore" width={15} height={15} />
									Restore
								</button>
								<button
									type="button"
									className="IconButton IconButton--danger"
									aria-label={`Delete "${todo.text}" for good`}
									title="Delete for good"
									onClick={() => {
										focusAfter(index);
										purge([todo.id]);
									}}
								>
									<Icon name="x" />
								</button>
							</li>
						))}
					</ul>
					<div className="Trash-footer">
						<button
							ref={emptyButtonRef}
							type="button"
							className="Button Button--ghost Button--small"
							aria-expanded={confirming}
							onClick={() => { setConfirming(true); }}
						>
							Delete all for good…
						</button>
						<button
							type="button"
							className="Button Button--ghost Button--small"
							onClick={() => {
								restore(todos.map((todo) => todo.id));
								close();
							}}
						>
							Restore all
						</button>
					</div>
					{confirming && (
						<div className="DangerZone" role="group" aria-labelledby={`${headingId}-confirm`}>
							<p className="BackupPanel-text" id={`${headingId}-confirm`}>
								Delete {todos.length === 1 ? 'this task' : `these ${String(todos.length)} tasks`} for good?
							</p>
							<div className="BackupPanel-actions">
								<button
									type="button"
									className="Button Button--danger Button--small"
									onClick={() => {
										setConfirming(false);
										purge(todos.map((todo) => todo.id));
										headingRef.current?.focus();
									}}
								>
									Delete for good
								</button>
								<button
									type="button"
									className="Button Button--ghost Button--small"
									autoFocus
									onClick={() => {
										setConfirming(false);
										emptyButtonRef.current?.focus();
									}}
								>
									Cancel
								</button>
							</div>
						</div>
					)}
				</>
			)}
		</section>
	);
});
