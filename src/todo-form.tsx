import { memo, useState, type SubmitEvent } from 'react';

interface TodoFormProps {
	addTodo: (text: string) => void;
}

export const TodoForm = memo(function TodoForm({ addTodo }: TodoFormProps) {
	const [value, setValue] = useState('');

	const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const text = value.trim();
		if (!text) return;
		addTodo(text);
		setValue('');
	};

	return (
		<form className="TodoForm" onSubmit={handleSubmit}>
			<input
				value={value}
				onChange={(event) => { setValue(event.target.value); }}
				placeholder="Insert your todo"
				aria-label="New todo"
			/>
			<button type="submit" disabled={!value.trim()}>
				Add
			</button>
		</form>
	);
});
