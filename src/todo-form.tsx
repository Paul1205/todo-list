import { memo, useId, useState, type Ref, type SubmitEvent } from 'react';
import { describeDue, dateFromISO, formatTime } from './dates';
import { Icon, type IconName } from './icons';
import { parseQuickAdd, type QuickKind } from './quick-add';
import { TodoFieldsInputs } from './todo-fields';
import { EMPTY_FIELDS, NO_REPEAT, PRIORITY_LABELS, describeRepeat, type Priority, type RepeatRule, type TodoFields } from './todos';

interface TodoFormProps {
	addTodo: (fields: TodoFields) => void;
	/** The local date, for reading "tomorrow" and "friday". */
	today: string;
	inputRef?: Ref<HTMLInputElement>;
	/** What the box starts with, e.g. text shared from another app. */
	initialText?: string;
}

const KIND_NAMES: Record<QuickKind, string> = { due: 'due date', time: 'time', priority: 'priority', repeat: 'repeat', start: 'start date' };
const KIND_ICONS: Record<QuickKind, IconName> = { due: 'calendar', time: 'clock', priority: 'flag', repeat: 'repeat', start: 'calendar' };

export const TodoForm = memo(function TodoForm({ addTodo, today, inputRef, initialText = '' }: TodoFormProps) {
	const [value, setValue] = useState(initialText);
	const [priority, setPriority] = useState<Priority>('none');
	const [due, setDue] = useState<string | null>(null);
	const [time, setTime] = useState<string | null>(null);
	const [repeat, setRepeat] = useState<RepeatRule>(NO_REPEAT);
	// Findings the person dismissed: their words stay in the text.
	const [ignored, setIgnored] = useState<QuickKind[]>([]);
	const hintId = useId();

	// "Pay rent fri !high #home" adds "Pay rent", due Friday, high priority, tagged home.
	const parsed = parseQuickAdd(value, today, ignored);
	const now = dateFromISO(today);
	const chips: { kind: QuickKind; label: string }[] = [];
	if (parsed.due) chips.push({ kind: 'due', label: `Due ${describeDue(parsed.due, now).label}` });
	if (parsed.time) chips.push({ kind: 'time', label: `At ${formatTime(parsed.time)}${parsed.due ?? due ? '' : ' today'}` });
	if (parsed.priority) chips.push({ kind: 'priority', label: `${PRIORITY_LABELS[parsed.priority]} priority` });
	if (parsed.repeat) chips.push({ kind: 'repeat', label: describeRepeat(parsed.repeat) });
	if (parsed.start) chips.push({ kind: 'start', label: `Starts ${describeDue(parsed.start, now).label}` });

	const reset = () => {
		setValue('');
		setPriority('none');
		setDue(null);
		setTime(null);
		setRepeat(NO_REPEAT);
		setIgnored([]);
	};

	const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!value.trim()) return;
		// What was typed wins over the pickers: it is the most recent thing the person said.
		addTodo({
			...EMPTY_FIELDS,
			text: parsed.text,
			tags: parsed.tags,
			priority: parsed.priority ?? priority,
			// A time with no date is for today.
			due: parsed.due ?? due ?? (parsed.time ? today : null),
			time: parsed.time ?? time,
			start: parsed.start ?? null,
			...(parsed.repeat ?? repeat),
		});
		reset();
	};

	return (
		<form className="TodoForm Card" onSubmit={handleSubmit}>
			<div className="TodoForm-row">
				<Icon name="plus" className="TodoForm-icon" />
				<input
					ref={inputRef}
					value={value}
					onChange={(event) => {
						setValue(event.target.value);
						if (!event.target.value) setIgnored([]);
					}}
					placeholder="Add a task…"
					aria-label="New todo"
					aria-describedby={hintId}
					autoComplete="off"
					enterKeyHint="done"
				/>
				<button type="submit" className="Button Button--primary" disabled={!value.trim()}>
					Add
				</button>
			</div>
			<div className="QuickChips" aria-live="polite">
				{chips.map((chip) => (
					<span key={chip.kind} className="QuickChip">
						<Icon name={KIND_ICONS[chip.kind]} width={13} height={13} />
						{chip.label}
						<button
							type="button"
							className="QuickChip-remove"
							aria-label={`Keep "${parsed.found[chip.kind] ?? ''}" as text, not as the ${KIND_NAMES[chip.kind]}`}
							title="Keep as text"
							onClick={() => { setIgnored((kinds) => [...kinds, chip.kind]); }}
						>
							×
						</button>
					</span>
				))}
			</div>
			<div className="TodoForm-fields">
				<TodoFieldsInputs priority={priority} setPriority={setPriority} due={due} setDue={setDue} time={time} setTime={setTime} repeat={repeat} setRepeat={setRepeat} />
				<span className="TodoForm-hint" id={hintId}>Type #tags, dates like “fri” or “dec 24”, times like “3pm”, and !high</span>
			</div>
		</form>
	);
});
