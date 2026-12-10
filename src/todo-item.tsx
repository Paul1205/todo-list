import { memo, useEffect, useRef, useState, type MouseEvent, type SubmitEvent } from 'react';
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
			<li className="TodoItem isEditable">
				<form className="TodoEditForm" onSubmit={save}>
					<input
						className={`TodoText ${status}`}
						value={draft}
						onChange={(event) => { setDraft(event.target.value); }}
						onKeyDown={(event) => { if (event.key === 'Escape') cancel(); }}
						aria-label="Edit todo"
						autoFocus
					/>
					<div className="TodoActions">
						<button type="submit" disabled={!draft.trim()}>Save</button>
						<button type="button" onClick={cancel}>Cancel</button>
					</div>
				</form>
			</li>
		);
	}

	return (
		<li className="TodoItem isDisabled">
			<label className="TodoContent">
				<input
					type="checkbox"
					className="TodoInputCheckbox"
					checked={status === COMPLETED}
					onChange={() => { handleStatus(id); }}
				/>
				<span className={`TodoText ${status}`}>{text}</span>
			</label>
			<div className="TodoActions">
				{/* The names include the todo text so screen-reader users can tell rows apart. */}
				<button
					type="button"
					ref={editButtonRef}
					className="EditButton"
					aria-label={`Edit "${text}"`}
					onClick={startEditing}
				>
					Edit
				</button>
				<button
					type="button"
					className="TodoRemoveButton"
					aria-label={`Delete "${text}"`}
					onClick={removeTodo}
				>
					Delete
				</button>
			</div>
		</li>
	);
});
