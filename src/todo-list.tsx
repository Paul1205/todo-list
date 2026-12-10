import { memo } from 'react';
import { TodoItem, type TodoItemHandlers } from './todo-item';
import type { Todo } from './todos';

interface TodoListProps extends TodoItemHandlers {
	todos: Todo[];
	/** Shown when `todos` is empty, e.g. because the filter hides every todo. */
	emptyMessage: string | null;
	activeTodos: number;
	completedTodos: number;
}

export const TodoList = memo(function TodoList({ todos, emptyMessage, remove, handleStatus, activeTodos, completedTodos, editTodo, handleSave, focusNewTodo }: TodoListProps) {
	return (
		<div>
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
			<p>Active: {activeTodos}</p>
			<p>Completed: {completedTodos}</p>
		</div>
	);
});
