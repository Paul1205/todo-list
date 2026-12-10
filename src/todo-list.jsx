import { memo } from 'react';
import { TodoItem } from './todo-item';

export const TodoList = memo(function TodoList({ todos, remove, handleStatus, activeTodos, completedTodos, editTodo, handleSave }) {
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
					/>
				))}
			</ul>
			<p>Active: {activeTodos}</p>
			<p>Completed: {completedTodos}</p>
		</div>
	);
});
