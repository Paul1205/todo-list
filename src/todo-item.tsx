import { memo, useEffect, useRef, useState, type MouseEvent, type SubmitEvent } from 'react';
import { Icon } from './icons';
import { COMPLETED, type Todo } from './todos';

export interface TodoItemHandlers {
	remove: (id: string) => void;
	handleStatus: (id: string) => void;
	editTodo: (id: string, isEditable: boolean) => void;
	handleSave: (id: string, text: string) => void;
	/** Called when deleting the last todo leaves no other row to move focus to. */
	focusNewTodo: () => void;
}

interface TodoItemProps extends TodoItemHandlers {
	todo: Todo;
}

export const TodoItem = memo(function TodoItem({ todo, remove, handleStatus, editTodo, handleSave, focusNewTodo }: TodoItemProps) {
	const { id, status, text, isEditable } = todo;
	const [draft, setDraft] = useState(text);
	const editButtonRef = useRef<HTMLButtonElement>(null);
	// Set when Save or Cancel closes the editor, so focus returns to this row's Edit button
	// instead of falling back to <body> when the edit form unmounts.
	const restoreFocus = useRef(false);

	useEffect(() => {
		if (!isEditable && restoreFocus.current) {
			restoreFocus.current = false;
			editButtonRef.current?.focus();
		}
	}, [isEditable]);

	const startEditing = () => {
		setDraft(text); // always start from the current text, never a stale draft
		editTodo(id, true);
	};

	const save = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const trimmed = draft.trim();
		if (!trimmed) return;
		restoreFocus.current = true;
		handleSave(id, trimmed);
	};

	const cancel = () => {
		setDraft(text);
		restoreFocus.current = true;
		editTodo(id, false);
	};

	const removeTodo = (event: MouseEvent<HTMLButtonElement>) => {
		// Move focus to the row that takes this one's place (next, else previous) before the
		// row disappears; with no rows left, go to the new-todo input. Neighbouring rows are
		// keyed, so the element focused here survives the re-render.
		const row = event.currentTarget.closest('li');
		const neighbour = row?.nextElementSibling ?? row?.previousElementSibling;
		const target = neighbour?.querySelector('input');
		if (target) target.focus();
		else focusNewTodo();
		remove(id);
	};

	if (isEditable) {
		return (
			<li className="TodoItem isEditing">
				<form className="TodoEditForm" onSubmit={save}>
					<input
						className="TodoEditInput"
						value={draft}
						onChange={(event) => { setDraft(event.target.value); }}
						onKeyDown={(event) => { if (event.key === 'Escape') cancel(); }}
						aria-label="Edit todo"
						autoComplete="off"
						autoFocus
					/>
					<div className="TodoEditActions">
						<button type="button" className="Button Button--ghost" onClick={cancel}>Cancel</button>
						<button type="submit" className="Button Button--primary" disabled={!draft.trim()}>Save</button>
					</div>
				</form>
			</li>
		);
	}

	return (
		<li className={`TodoItem ${status}`}>
			<label className="TodoContent">
				<input
					type="checkbox"
					className="Checkbox"
					checked={status === COMPLETED}
					onChange={() => { handleStatus(id); }}
				/>
				<span className="TodoText">{text}</span>
			</label>
			<div className="TodoActions">
				{/* The names include the todo text so screen-reader users can tell rows apart. */}
				<button
					type="button"
					ref={editButtonRef}
					className="IconButton"
					aria-label={`Edit "${text}"`}
					title="Edit"
					onClick={startEditing}
				>
					<Icon name="pencil" />
				</button>
				<button
					type="button"
					className="IconButton IconButton--danger"
					aria-label={`Delete "${text}"`}
					title="Delete"
					onClick={removeTodo}
				>
					<Icon name="trash" />
				</button>
			</div>
		</li>
	);
});
