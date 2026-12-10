import { memo } from 'react';
import { TodoItem, type TodoItemHandlers } from './todo-item';
import type { Todo } from './todos';

interface TodoListProps extends TodoItemHandlers {
	todos: Todo[];
	activeTodos: number;
	completedTodos: number;
}

export const TodoList = memo(function TodoList({ todos, remove, handleStatus, activeTodos, completedTodos, editTodo, handleSave, focusNewTodo }: TodoListProps) {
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
			<p>Active: {activeTodos}</p>
			<p>Completed: {completedTodos}</p>
		</div>
	);
});
