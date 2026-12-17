import { memo, useId } from 'react';

interface ShortcutsHelpProps {
	open: boolean;
	setOpen: (open: boolean) => void;
	/** Alt+↑/↓ reorders only in a view in the list's own order. */
	canReorder: boolean;
}

const ROW_KEYS: [string[], string][] = [
	[['J'], 'next task'],
	[['K'], 'previous task'],
	[['X'], 'check off'],
	[['E'], 'edit'],
	[['S'], 'skip a repeating task'],
	[['T'], 'move to today'],
	[['Delete'], 'delete'],
];

/** The keyboard shortcuts: the main ones always, the rest when opened (or with ?). */
export const ShortcutsHelp = memo(function ShortcutsHelp({ open, setOpen, canReorder }: ShortcutsHelpProps) {
	const listId = useId();
	return (
		<div className="Shortcuts">
			<p className="Shortcuts-main">
				<span><kbd>N</kbd> new task</span>
				<span><kbd>/</kbd> search</span>
				{canReorder && <span><kbd>Alt</kbd> <kbd>↑</kbd> <kbd>↓</kbd> reorder</span>}
				<span><kbd>Ctrl</kbd> <kbd>Z</kbd> undo</span>
				<button
					type="button"
					className="Shortcuts-more"
					aria-expanded={open}
					aria-controls={listId}
					aria-keyshortcuts="?"
					onClick={() => { setOpen(!open); }}
				>
					<kbd>?</kbd> {open ? 'fewer' : 'more'} shortcuts
				</button>
			</p>
			{open && (
				<div id={listId} className="Shortcuts-all">
					<p className="Shortcuts-note">On the task that has focus:</p>
					<ul className="Shortcuts-list">
						{ROW_KEYS.map(([keys, what]) => (
							<li key={what}>
								{keys.map((key) => <kbd key={key}>{key}</kbd>)} {what}
							</li>
						))}
					</ul>
				</div>
			)}
		</div>
	);
});
