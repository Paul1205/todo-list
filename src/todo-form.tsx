import { memo, useState, type Ref, type SubmitEvent } from 'react';
import { Icon } from './icons';

interface TodoFormProps {
	addTodo: (text: string) => void;
	inputRef?: Ref<HTMLInputElement>;
}

export const TodoForm = memo(function TodoForm({ addTodo, inputRef }: TodoFormProps) {
	const [value, setValue] = useState('');

	const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const text = value.trim();
		if (!text) return;
		addTodo(text);
		setValue('');
	};

	return (
		<form className="TodoForm Card" onSubmit={handleSubmit}>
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
		</form>
	);
});
