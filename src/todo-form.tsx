import { memo, useState, type Ref, type SubmitEvent } from 'react';
import { Icon } from './icons';
import { TodoFieldsInputs } from './todo-fields';
import type { Priority, TodoFields } from './todos';

interface TodoFormProps {
	addTodo: (fields: TodoFields) => void;
	inputRef?: Ref<HTMLInputElement>;
}

export const TodoForm = memo(function TodoForm({ addTodo, inputRef }: TodoFormProps) {
	const [value, setValue] = useState('');
	const [priority, setPriority] = useState<Priority>('none');
	const [due, setDue] = useState<string | null>(null);

	const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const text = value.trim();
		if (!text) return;
		addTodo({ text, priority, due });
		setValue('');
		setPriority('none');
		setDue(null);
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
					autoComplete="off"
					enterKeyHint="done"
				/>
				<button type="submit" className="Button Button--primary" disabled={!value.trim()}>
					Add
				</button>
			</div>
			<div className="TodoForm-fields">
				<TodoFieldsInputs priority={priority} setPriority={setPriority} due={due} setDue={setDue} />
			</div>
		</form>
	);
});
