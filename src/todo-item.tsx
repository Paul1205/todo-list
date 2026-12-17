import { memo, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type SubmitEvent } from 'react';
import { Icon } from './icons';
import { addInterval, dateFromISO, describeDue, formatTime } from './dates';
import { TodoFieldsInputs } from './todo-fields';
import { COMPLETED, MAX_NOTES_LENGTH, MAX_SUBTASKS, MAX_SUBTASK_LENGTH, PRIORITY_LABELS, describeRepeat, parseTagInput, type Priority, type RepeatRule, type Subtask, type Todo, type TodoFields } from './todos';

/** A repeating todo's row says how often it was done in this many days. */
const RECENT_DAYS = 30;

const timesIn = (n: number) => `${n === 1 ? 'once' : n === 2 ? 'twice' : `${String(n)} times`} in the last ${String(RECENT_DAYS)} days`;

export interface TodoItemHandlers {
	remove: (id: string) => void;
	handleStatus: (id: string) => void;
	editTodo: (id: string, isEditable: boolean) => void;
	handleSave: (id: string, fields: TodoFields) => void;
	/** Tick or untick one step of a todo's checklist. */
	toggleSubtask: (id: string, subtaskId: string) => void;
	/** Move a repeating todo to its next date without counting it as done. */
	skip: (id: string) => void;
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
	/** In selection mode the row's checkbox selects it instead of checking it off. */
	selecting: boolean;
	selected: boolean;
	select: (id: string) => void;
	/** Vertical offset while a drag is in progress, in pixels. */
	offset: number;
	isDragging: boolean;
}

export const TodoItem = memo(function TodoItem({
	todo,
	today,
	canReorder,
	selecting,
	selected,
	select,
	remove,
	handleStatus,
	editTodo,
	handleSave,
	toggleSubtask,
	reschedule,
	skip,
	focusNewTodo,
	moveBy,
	dragStart,
	dragMove,
	dragEnd,
	offset,
	isDragging,
}: TodoItemProps) {
	const { id, status, text, isEditable, priority, due, time, start, notes, tags, repeat, every, weekdaysOnly, afterDone, subtasks, history } = todo;
	const rule: RepeatRule = { repeat, every, weekdaysOnly, afterDone };
	const [draft, setDraft] = useState(text);
	const [draftPriority, setDraftPriority] = useState<Priority>(priority);
	const [draftDue, setDraftDue] = useState(due);
	const [draftTime, setDraftTime] = useState(time);
	const [draftStart, setDraftStart] = useState(start);
	const [draftNotes, setDraftNotes] = useState(notes);
	const [draftTags, setDraftTags] = useState(tags.join(' '));
	const [draftRepeat, setDraftRepeat] = useState<RepeatRule>(rule);
	const [draftSubtasks, setDraftSubtasks] = useState<Subtask[]>(subtasks);
	const [newStep, setNewStep] = useState('');
	// Whether the row shows its checklist; this tab's view only, not saved.
	const [showSteps, setShowSteps] = useState(false);
	const stepsId = useId();
	const newStepRef = useRef<HTMLInputElement>(null);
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
		setDraftTime(time);
		setDraftStart(start);
		setDraftNotes(notes);
		setDraftTags(tags.join(' '));
		setDraftRepeat(rule);
		setDraftSubtasks(subtasks);
		setNewStep('');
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
			time: draftTime,
			start: draftStart,
			notes: draftNotes.trim(),
			tags: parseTagInput(draftTags),
			...draftRepeat,
			// A step typed but not yet added is kept rather than lost on Save.
			subtasks: newStep.trim() ? [...draftSubtasks, { id: crypto.randomUUID(), text: newStep.trim(), done: false }] : draftSubtasks,
		});
	};

	const addStep = () => {
		const stepText = newStep.trim();
		if (!stepText || draftSubtasks.length >= MAX_SUBTASKS) return;
		setDraftSubtasks((steps) => [...steps, { id: crypto.randomUUID(), text: stepText, done: false }]);
		setNewStep('');
		newStepRef.current?.focus();
	};

	const updateStep = (stepId: string, change: Partial<Subtask>) => {
		setDraftSubtasks((steps) => steps.map((step) => (step.id === stepId ? { ...step, ...change } : step)));
	};

	const removeStep = (stepId: string) => {
		setDraftSubtasks((steps) => steps.filter((step) => step.id !== stepId));
		newStepRef.current?.focus();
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
					<fieldset className="StepsEditor">
						<legend>Checklist</legend>
						{draftSubtasks.length > 0 && (
							<ul className="StepsEditor-list">
								{draftSubtasks.map((step, index) => (
									<li key={step.id} className="StepsEditor-item">
										<input
											type="checkbox"
											className="Checkbox Checkbox--small"
											checked={step.done}
											onChange={() => { updateStep(step.id, { done: !step.done }); }}
											aria-label={`Step ${String(index + 1)} done`}
										/>
										<input
											className="StepsEditor-input"
											value={step.text}
											onChange={(event) => { updateStep(step.id, { text: event.target.value }); }}
											onKeyDown={cancelOnEscape}
											aria-label={`Step ${String(index + 1)}`}
											maxLength={MAX_SUBTASK_LENGTH}
											autoComplete="off"
										/>
										<button
											type="button"
											className="IconButton IconButton--danger IconButton--small"
											aria-label={`Remove step "${step.text}"`}
											title="Remove step"
											onClick={() => { removeStep(step.id); }}
										>
											<Icon name="trash" width={15} height={15} />
										</button>
									</li>
								))}
							</ul>
						)}
						{draftSubtasks.length < MAX_SUBTASKS && (
							<div className="StepsEditor-add">
								<Icon name="plus" width={15} height={15} />
								<input
									ref={newStepRef}
									className="StepsEditor-input"
									value={newStep}
									onChange={(event) => { setNewStep(event.target.value); }}
									onKeyDown={(event) => {
										// Enter adds the step instead of saving the whole todo.
										if (event.key === 'Enter' && newStep.trim()) {
											event.preventDefault();
											addStep();
										}
										cancelOnEscape(event);
									}}
									aria-label="New step"
									placeholder="Add a step"
									maxLength={MAX_SUBTASK_LENGTH}
									autoComplete="off"
								/>
							</div>
						)}
					</fieldset>
					<div className="TodoEditFields">
						<TodoFieldsInputs
							priority={draftPriority}
							setPriority={setDraftPriority}
							due={draftDue}
							setDue={setDraftDue}
							time={draftTime}
							setTime={setDraftTime}
							repeat={draftRepeat}
							setRepeat={setDraftRepeat}
							start={draftStart}
							setStart={setDraftStart}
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
	const stepsDone = subtasks.filter((step) => step.done).length;
	const overdue = !completed && due !== null && due < today;
	const dueDay = due ? describeDue(due, dateFromISO(today)) : null;
	const dueInfo = dueDay && time ? { ...dueDay, label: `${dueDay.label}, ${formatTime(time)}` } : dueDay;
	// Starts later: until then it stays out of Today, Upcoming and Active.
	const startsLabel = !completed && start !== null && start > today ? describeDue(start, dateFromISO(today)).label : null;
	// How often a repeating todo was done in the last 30 days.
	const monthAgo = dateFromISO(addInterval(today, 'daily', -(RECENT_DAYS - 1))).getTime();
	const doneRecently = repeat === 'none' ? 0 : history.filter((at) => Date.parse(at) >= monthAgo).length;
	const hasMeta = priority !== 'none' || dueInfo !== null || startsLabel !== null || repeat !== 'none' || tags.length > 0 || subtasks.length > 0;
	const description = [
		priority === 'none' ? null : `${PRIORITY_LABELS[priority]} priority`,
		startsLabel === null ? null : `Starts ${startsLabel}`,
		dueInfo === null ? null : `${dueInfo.tone === 'overdue' && !completed ? 'Overdue, due' : 'Due'} ${dueInfo.label}`,
		repeat === 'none' ? null : `Repeats ${describeRepeat(rule).toLowerCase()}`,
		doneRecently === 0 ? null : `Done ${timesIn(doneRecently)}`,
		tags.length === 0 ? null : `Tagged ${tags.join(', ')}`,
		subtasks.length === 0 ? null : `${String(stepsDone)} of ${String(subtasks.length)} steps done`,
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
			className={`TodoItem ${status}${isDragging ? ' isDragging' : ''}${selecting && selected ? ' isSelected' : ''}`}
			data-id={id}
			style={style}
			onKeyDown={onRowKeyDown}
		>
			{canReorder && !selecting && (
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
				{selecting ? (
					<input
						id={checkboxId}
						type="checkbox"
						className="Checkbox Checkbox--select"
						checked={selected}
						onChange={() => { select(id); }}
						aria-label={`Select "${text}"`}
						aria-describedby={describedBy}
					/>
				) : (
					<input
						id={checkboxId}
						type="checkbox"
						className="Checkbox"
						checked={completed}
						onChange={() => { handleStatus(id); }}
						aria-describedby={describedBy}
					/>
				)}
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
								{startsLabel !== null && (
									<span className="Chip Chip--start">
										<Icon name="hourglass" width={12} height={12} />
										Starts {startsLabel}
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
										{describeRepeat(rule)}
									</span>
								)}
								{doneRecently > 0 && (
									<span className="Chip Chip--history" title={`Done ${timesIn(doneRecently)}`}>
										<Icon name="check" width={12} height={12} />
										{doneRecently}× in {RECENT_DAYS} days
									</span>
								)}
								{tags.map((tag) => (
									<span key={tag} className="Chip Chip--tag">#{tag}</span>
								))}
							</span>
						</>
					)}
					{subtasks.length > 0 && (
						<>
							<button
								type="button"
								className={`StepsToggle${stepsDone === subtasks.length ? ' isDone' : ''}`}
								aria-expanded={showSteps}
								aria-controls={stepsId}
								aria-label={`${String(stepsDone)}/${String(subtasks.length)} steps done, "${text}"`}
								onClick={() => { setShowSteps((shown) => !shown); }}
							>
								<Icon name="checklist" width={13} height={13} />
								{stepsDone}/{subtasks.length}
								<Icon name="chevron" width={12} height={12} className="StepsToggle-chevron" />
							</button>
							{showSteps && (
								<ul className="Steps" id={stepsId}>
									{subtasks.map((step) => (
										<li key={step.id} className={`Step${step.done ? ' isDone' : ''}`}>
											<label>
												<input
													type="checkbox"
													className="Checkbox Checkbox--small"
													checked={step.done}
													onChange={() => { toggleSubtask(id, step.id); }}
												/>
												<span>{step.text}</span>
											</label>
										</li>
									))}
								</ul>
							)}
						</>
					)}
					{overdue && !selecting && (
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
			{!selecting && (
			<div className="TodoActions">
				{/* The names include the todo text so screen-reader users can tell rows apart. */}
				{repeat !== 'none' && !completed && (
					<button
						type="button"
						className="IconButton"
						data-action="skip"
						aria-label={`Skip "${text}" this time`}
						aria-keyshortcuts="S"
						title="Skip this time: on to the next date, not counted as done"
						onClick={() => { skip(id); }}
					>
						<Icon name="skip" />
					</button>
				)}
				<button
					type="button"
					ref={editButtonRef}
					className="IconButton"
					data-action="edit"
					aria-keyshortcuts="E"
					aria-label={`Edit "${text}"`}
					title="Edit"
					onClick={startEditing}
				>
					<Icon name="pencil" />
				</button>
				<button
					type="button"
					className="IconButton IconButton--danger"
					data-action="delete"
					aria-keyshortcuts="Delete"
					aria-label={`Delete "${text}"`}
					title="Delete"
					onClick={removeTodo}
				>
					<Icon name="trash" />
				</button>
			</div>
			)}
		</li>
	);
});
