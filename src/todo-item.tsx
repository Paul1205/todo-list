import { memo, useState, type SubmitEvent } from 'react';
import { COMPLETED, type Todo } from './todos';

export interface TodoItemHandlers {
	remove: (id: string) => void;
	handleStatus: (id: string) => void;
	editTodo: (id: string, isEditable: boolean) => void;
	handleSave: (id: string, text: string) => void;
}

interface TodoItemProps extends TodoItemHandlers {
	todo: Todo;
}

export const TodoItem = memo(function TodoItem({ todo, remove, handleStatus, editTodo, handleSave }: TodoItemProps) {
	const { id, status, text, isEditable } = todo;
	const [draft, setDraft] = useState(text);

	const startEditing = () => {
		setDraft(text); // always start from the current text, never a stale draft
		editTodo(id, true);
	};

	const save = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const trimmed = draft.trim();
		if (!trimmed) return;
		handleSave(id, trimmed);
	};

	const cancel = () => {
		setDraft(text);
		editTodo(id, false);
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
				<button type="button" className="EditButton" onClick={startEditing}>Edit</button>
				<button type="button" className="TodoRemoveButton" title="remove todo" onClick={() => { remove(id); }}>Delete</button>
			</div>
		</li>
	);
});
