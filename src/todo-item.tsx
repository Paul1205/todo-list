import { memo, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type SubmitEvent } from 'react';
import { Icon } from './icons';
import { addInterval, dateFromISO, describeDue } from './dates';
import { TodoFieldsInputs } from './todo-fields';
import { COMPLETED, MAX_NOTES_LENGTH, PRIORITY_LABELS, REPEAT_LABELS, parseTagInput, type Priority, type Repeat, type Todo, type TodoFields } from './todos';

export interface TodoItemHandlers {
	remove: (id: string) => void;
	handleStatus: (id: string) => void;
	editTodo: (id: string, isEditable: boolean) => void;
	handleSave: (id: string, fields: TodoFields) => void;
	/** Give a todo a new due date (the overdue row's Today and Tomorrow buttons). */
	reschedule: (id: string, due: string) => void;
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
	/** False while the list is sorted, when the on-screen order is not the saved order. */
	canReorder: boolean;
	/** Vertical offset while a drag is in progress, in pixels. */
	offset: number;
	isDragging: boolean;
}

export const TodoItem = memo(function TodoItem({
	todo,
	today,
	canReorder,
	remove,
	handleStatus,
	editTodo,
	handleSave,
	reschedule,
	focusNewTodo,
	moveBy,
	dragStart,
	dragMove,
	dragEnd,
	offset,
	isDragging,
}: TodoItemProps) {
	const { id, status, text, isEditable, priority, due, notes, tags, repeat } = todo;
	const [draft, setDraft] = useState(text);
	const [draftPriority, setDraftPriority] = useState<Priority>(priority);
	const [draftDue, setDraftDue] = useState(due);
	const [draftNotes, setDraftNotes] = useState(notes);
	const [draftTags, setDraftTags] = useState(tags.join(' '));
	const [draftRepeat, setDraftRepeat] = useState<Repeat>(repeat);
	const notesId = useId();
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
		setDraftNotes(notes);
		setDraftTags(tags.join(' '));
		setDraftRepeat(repeat);
		editTodo(id, true);
	};

	const save = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const trimmed = draft.trim();
		if (!trimmed) return;
		restoreFocus.current = true;
		handleSave(id, {
			text: trimmed,
			priority: draftPriority,
			due: draftDue,
			notes: draftNotes.trim(),
			tags: parseTagInput(draftTags),
			repeat: draftRepeat,
		});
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

	const cancelOnEscape = (event: KeyboardEvent<HTMLElement>) => { if (event.key === 'Escape') cancel(); };

	if (isEditable) {
		return (
			<li className="TodoItem isEditing" data-id={id} style={style}>
				<form className="TodoEditForm" onSubmit={save}>
					<input
						className="TodoEditInput"
						value={draft}
						onChange={(event) => { setDraft(event.target.value); }}
						onKeyDown={cancelOnEscape}
						aria-label="Edit todo"
						autoComplete="off"
						autoFocus
					/>
					<textarea
						className="TodoEditNotes"
						value={draftNotes}
						onChange={(event) => { setDraftNotes(event.target.value); }}
						onKeyDown={cancelOnEscape}
						aria-label="Notes"
						placeholder="Notes"
						rows={2}
						maxLength={MAX_NOTES_LENGTH}
					/>
					<label className="TodoEditTags">
						<Icon name="tag" width={15} height={15} />
						<input
							value={draftTags}
							onChange={(event) => { setDraftTags(event.target.value); }}
							onKeyDown={cancelOnEscape}
							aria-label="Tags"
							placeholder="Tags, separated by spaces"
							autoComplete="off"
						/>
					</label>
					<div className="TodoEditFields">
						<TodoFieldsInputs
							priority={draftPriority}
							setPriority={setDraftPriority}
							due={draftDue}
							setDue={setDraftDue}
							repeat={draftRepeat}
							setRepeat={setDraftRepeat}
						/>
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
	const overdue = !completed && due !== null && due < today;
	const dueInfo = due ? describeDue(due, dateFromISO(today)) : null;
	const hasMeta = priority !== 'none' || dueInfo !== null || repeat !== 'none' || tags.length > 0;
	const description = [
		priority === 'none' ? null : `${PRIORITY_LABELS[priority]} priority`,
		dueInfo === null ? null : `${dueInfo.tone === 'overdue' && !completed ? 'Overdue, due' : 'Due'} ${dueInfo.label}`,
		repeat === 'none' ? null : `Repeats ${REPEAT_LABELS[repeat].toLowerCase()}`,
		tags.length === 0 ? null : `Tagged ${tags.join(', ')}`,
	]
		.filter(Boolean)
		.join(', ');
	const describedBy = [hasMeta ? metaId : null, notes ? notesId : null].filter(Boolean).join(' ') || undefined;

	// Alt+Up/Down moves the row from anywhere inside it; on the drag handle plain arrows work too.
	const onRowKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
		if (!canReorder || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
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
			{canReorder && (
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
			)}
			{/* The chips sit outside the label, so the checkbox is named by the text alone and
			    described by the chips. */}
			<div className="TodoContent">
				<input
					id={checkboxId}
					type="checkbox"
					className="Checkbox"
					checked={completed}
					onChange={() => { handleStatus(id); }}
					aria-describedby={describedBy}
				/>
				<div className="TodoBody">
					<label htmlFor={checkboxId} className="TodoText">{text}</label>
					{notes && <p className="TodoNotes" id={notesId}>{notes}</p>}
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
								{repeat !== 'none' && (
									<span className="Chip Chip--repeat">
										<Icon name="repeat" width={12} height={12} />
										{REPEAT_LABELS[repeat]}
									</span>
								)}
								{tags.map((tag) => (
									<span key={tag} className="Chip Chip--tag">#{tag}</span>
								))}
							</span>
						</>
					)}
					{overdue && (
						<span className="Snooze" role="group" aria-label={`Move "${text}"`}>
							<button type="button" className="Snooze-button" aria-label={`Move "${text}" to today`} onClick={() => { reschedule(id, today); }}>
								Today
							</button>
							<button type="button" className="Snooze-button" aria-label={`Move "${text}" to tomorrow`} onClick={() => { reschedule(id, addInterval(today, 'daily')); }}>
								Tomorrow
							</button>
						</span>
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
