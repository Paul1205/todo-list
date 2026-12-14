import { memo, useId, useState, type Ref, type SubmitEvent } from 'react';
import { Icon } from './icons';
import { TodoFieldsInputs } from './todo-fields';
import { EMPTY_FIELDS, extractHashtags, type Priority, type Repeat, type TodoFields } from './todos';

interface TodoFormProps {
	addTodo: (fields: TodoFields) => void;
	inputRef?: Ref<HTMLInputElement>;
}

export const TodoForm = memo(function TodoForm({ addTodo, inputRef }: TodoFormProps) {
	const [value, setValue] = useState('');
	const [priority, setPriority] = useState<Priority>('none');
	const [due, setDue] = useState<string | null>(null);
	const [repeat, setRepeat] = useState<Repeat>('none');
	const hintId = useId();

	const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!value.trim()) return;
		// "Buy milk #errands" adds "Buy milk", tagged errands.
		const { text, tags } = extractHashtags(value);
		addTodo({ ...EMPTY_FIELDS, text, tags, priority, due, repeat });
		setValue('');
		setPriority('none');
		setDue(null);
		setRepeat('none');
	};

	return (
		<form className="TodoForm Card" onSubmit={handleSubmit}>
			<div className="TodoForm-row">
				<Icon name="plus" className="TodoForm-icon" />
				<input
					ref={inputRef}
					value={value}
					onChange={(event) => { setValue(event.target.value); }}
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
			<div className="TodoForm-fields">
				<TodoFieldsInputs priority={priority} setPriority={setPriority} due={due} setDue={setDue} repeat={repeat} setRepeat={setRepeat} />
				<span className="TodoForm-hint" id={hintId}>Add tags with #, like #work</span>
			</div>
		</form>
	);
});
