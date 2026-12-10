import { memo, useState } from 'react';
import { COMPLETED } from './todos';

export const TodoItem = memo(function TodoItem({ todo, remove, handleStatus, editTodo, handleSave }) {
	const { id, status, text, isEditable } = todo;
	const [draft, setDraft] = useState(text);

	const startEditing = () => {
		setDraft(text); // always start from the current text, never a stale draft
		editTodo(id, true);
	};

	const save = (event) => {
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
						onChange={(event) => setDraft(event.target.value)}
						onKeyDown={(event) => event.key === 'Escape' && cancel()}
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
					onChange={() => handleStatus(id)}
				/>
				<span className={`TodoText ${status}`}>{text}</span>
			</label>
			<div className="TodoActions">
				<button type="button" className="EditButton" onClick={startEditing}>Edit</button>
				<button type="button" className="TodoRemoveButton" title="remove todo" onClick={() => remove(id)}>Delete</button>
			</div>
		</li>
	);
});
