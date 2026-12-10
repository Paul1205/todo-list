import { memo, useState, type Ref, type SubmitEvent } from 'react';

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
		<form className="TodoForm" onSubmit={handleSubmit}>
			<input
				ref={inputRef}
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
