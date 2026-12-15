import { memo, useId, useState, type Ref, type SubmitEvent } from 'react';
import { describeDue, dateFromISO } from './dates';
import { Icon, type IconName } from './icons';
import { parseQuickAdd, type QuickKind } from './quick-add';
import { TodoFieldsInputs } from './todo-fields';
import { EMPTY_FIELDS, PRIORITY_LABELS, REPEAT_LABELS, type Priority, type Repeat, type TodoFields } from './todos';

interface TodoFormProps {
	addTodo: (fields: TodoFields) => void;
	/** The local date, for reading "tomorrow" and "friday". */
	today: string;
	inputRef?: Ref<HTMLInputElement>;
}

const KIND_NAMES: Record<QuickKind, string> = { due: 'due date', priority: 'priority', repeat: 'repeat' };
const KIND_ICONS: Record<QuickKind, IconName> = { due: 'calendar', priority: 'flag', repeat: 'repeat' };

export const TodoForm = memo(function TodoForm({ addTodo, today, inputRef }: TodoFormProps) {
	const [value, setValue] = useState('');
	const [priority, setPriority] = useState<Priority>('none');
	const [due, setDue] = useState<string | null>(null);
	const [repeat, setRepeat] = useState<Repeat>('none');
	// Findings the person dismissed: their words stay in the text.
	const [ignored, setIgnored] = useState<QuickKind[]>([]);
	const hintId = useId();

	// "Pay rent fri !high #home" adds "Pay rent", due Friday, high priority, tagged home.
	const parsed = parseQuickAdd(value, today, ignored);
	const now = dateFromISO(today);
	const chips: { kind: QuickKind; label: string }[] = [];
	if (parsed.due) chips.push({ kind: 'due', label: `Due ${describeDue(parsed.due, now).label}` });
	if (parsed.priority) chips.push({ kind: 'priority', label: `${PRIORITY_LABELS[parsed.priority]} priority` });
	if (parsed.repeat) chips.push({ kind: 'repeat', label: REPEAT_LABELS[parsed.repeat] });

	const reset = () => {
		setValue('');
		setPriority('none');
		setDue(null);
		setRepeat('none');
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
			due: parsed.due ?? due,
			repeat: parsed.repeat ?? repeat,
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
				<TodoFieldsInputs priority={priority} setPriority={setPriority} due={due} setDue={setDue} repeat={repeat} setRepeat={setRepeat} />
				<span className="TodoForm-hint" id={hintId}>Type #tags, dates like “fri” or “dec 24”, and !high</span>
			</div>
		</form>
	);
});
