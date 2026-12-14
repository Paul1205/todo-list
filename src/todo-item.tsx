import { memo, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type SubmitEvent } from 'react';
import { Icon } from './icons';
import { dateFromISO, describeDue } from './dates';
import { TodoFieldsInputs } from './todo-fields';
import { COMPLETED, PRIORITY_LABELS, type Priority, type Todo, type TodoFields } from './todos';

export interface TodoItemHandlers {
	remove: (id: string) => void;
	handleStatus: (id: string) => void;
	editTodo: (id: string, isEditable: boolean) => void;
	handleSave: (id: string, fields: TodoFields) => void;
	/** Called when deleting the last todo leaves no other row to move focus to. */
	focusNewTodo: () => void;
}

/** Reordering, provided by the list. */
export interface TodoItemReorder {
	/** Move the todo one visible row up (-1) or down (+1). */
	moveBy: (id: string, step: -1 | 1) => void;
	dragStart: (id: string, clientY: number) => void;
	dragMove: (clientY: number) => void;
	dragEnd: (commit: boolean) => void;
}

interface TodoItemProps extends TodoItemHandlers, TodoItemReorder {
	todo: Todo;
	/** Today's local date (YYYY-MM-DD). A prop, so memo'd rows re-render when the day changes. */
	today: string;
	/** Vertical offset while a drag is in progress, in pixels. */
	offset: number;
	isDragging: boolean;
}

export const TodoItem = memo(function TodoItem({
	todo,
	today,
	remove,
	handleStatus,
	editTodo,
	handleSave,
	focusNewTodo,
	moveBy,
	dragStart,
	dragMove,
	dragEnd,
	offset,
	isDragging,
}: TodoItemProps) {
	const { id, status, text, isEditable, priority, due } = todo;
	const [draft, setDraft] = useState(text);
	const [draftPriority, setDraftPriority] = useState<Priority>(priority);
	const [draftDue, setDraftDue] = useState(due);
	const editButtonRef = useRef<HTMLButtonElement>(null);
	const metaId = useId();
	const checkboxId = useId();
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
		// Always start from the current values, never a stale draft.
		setDraft(text);
		setDraftPriority(priority);
		setDraftDue(due);
		editTodo(id, true);
	};

	const save = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const trimmed = draft.trim();
		if (!trimmed) return;
		restoreFocus.current = true;
		handleSave(id, { text: trimmed, priority: draftPriority, due: draftDue });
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

	const style: CSSProperties | undefined = offset ? { transform: `translateY(${String(offset)}px)` } : undefined;

	if (isEditable) {
		return (
			<li className="TodoItem isEditing" data-id={id} style={style}>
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
					<div className="TodoEditFields">
						<TodoFieldsInputs priority={draftPriority} setPriority={setDraftPriority} due={draftDue} setDue={setDraftDue} />
						<div className="TodoEditActions">
							<button type="button" className="Button Button--ghost" onClick={cancel}>Cancel</button>
							<button type="submit" className="Button Button--primary" disabled={!draft.trim()}>Save</button>
						</div>
					</div>
				</form>
			</li>
		);
	}

	const completed = status === COMPLETED;
	const dueInfo = due ? describeDue(due, dateFromISO(today)) : null;
	const hasMeta = priority !== 'none' || dueInfo !== null;
	const description = [
		priority === 'none' ? null : `${PRIORITY_LABELS[priority]} priority`,
		dueInfo === null ? null : `${dueInfo.tone === 'overdue' && !completed ? 'Overdue, due' : 'Due'} ${dueInfo.label}`,
	]
		.filter(Boolean)
		.join(', ');

	// Alt+Up/Down moves the row from anywhere inside it; on the drag handle plain arrows work too.
	const onRowKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
		if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
		event.preventDefault();
		moveBy(id, event.key === 'ArrowUp' ? -1 : 1);
	};

	const onHandleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
		if (event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
		event.preventDefault();
		moveBy(id, event.key === 'ArrowUp' ? -1 : 1);
	};

	const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
		if (event.button !== 0) return;
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		dragStart(id, event.clientY);
	};

	const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
		if (!isDragging) return;
		event.currentTarget.releasePointerCapture(event.pointerId);
		dragEnd(true);
	};

	return (
		<li
			className={`TodoItem ${status}${isDragging ? ' isDragging' : ''}`}
			data-id={id}
			style={style}
			onKeyDown={onRowKeyDown}
		>
			<button
				type="button"
				className="DragHandle"
				aria-label={`Reorder "${text}"`}
				aria-keyshortcuts="ArrowUp ArrowDown"
				title="Drag, or use the arrow keys, to reorder"
				onKeyDown={onHandleKeyDown}
				onPointerDown={onPointerDown}
				onPointerMove={(event) => { if (isDragging) dragMove(event.clientY); }}
				onPointerUp={onPointerUp}
				onPointerCancel={() => { if (isDragging) dragEnd(false); }}
			>
				<Icon name="grip" width={16} height={16} />
			</button>
			{/* The chips sit outside the label, so the checkbox is named by the text alone and
			    described by the chips. */}
			<div className="TodoContent">
				<input
					id={checkboxId}
					type="checkbox"
					className="Checkbox"
					checked={completed}
					onChange={() => { handleStatus(id); }}
					aria-describedby={hasMeta ? metaId : undefined}
				/>
				<div className="TodoBody">
					<label htmlFor={checkboxId} className="TodoText">{text}</label>
					{hasMeta && (
						<>
							{/* Screen readers get one plain sentence; the chips are visual only. */}
							<span className="sr-only" id={metaId}>{description}</span>
							<span className="TodoMeta" aria-hidden="true">
								{priority !== 'none' && (
									<span className={`Chip Chip--${priority}`}>
										<Icon name="flag" width={12} height={12} />
										{PRIORITY_LABELS[priority]}
									</span>
								)}
								{dueInfo && (
									<span className={`Chip Chip--due-${completed ? 'done' : dueInfo.tone}`}>
										<Icon name="calendar" width={12} height={12} />
										{dueInfo.label}
									</span>
								)}
							</span>
						</>
					)}
				</div>
			</div>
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
