import { memo } from 'react';
import { TodoItem, type TodoItemHandlers } from './todo-item';
import type { Todo } from './todos';

interface TodoListProps extends TodoItemHandlers {
	todos: Todo[];
	/** Shown when `todos` is empty, e.g. because the filter hides every todo. */
	emptyMessage: string | null;
}

export const TodoList = memo(function TodoList({ todos, emptyMessage, remove, handleStatus, editTodo, handleSave, focusNewTodo }: TodoListProps) {
	return (
		<>
			<ul className="TodoList">
				{todos.map((todo) => (
					<TodoItem
						key={todo.id}
						todo={todo}
						remove={remove}
						handleStatus={handleStatus}
						editTodo={editTodo}
						handleSave={handleSave}
						focusNewTodo={focusNewTodo}
					/>
				))}
			</ul>
			{todos.length === 0 && emptyMessage && <p className="TodoEmpty">{emptyMessage}</p>}
		</>
	);
});
