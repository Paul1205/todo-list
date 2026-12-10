import { memo, useCallback, useEffect, useReducer } from 'react';
import { TodoList } from './todo-list';
import { Title } from './title';
import { TodoForm } from './todo-form';
import { ACTIVE, STORAGE_KEY, loadTodos, parseTodos, saveTodos, todosReducer } from './todos';

export const Board = memo(function Board() {
	const [todos, dispatch] = useReducer(todosReducer, undefined, loadTodos);

	useEffect(() => {
		saveTodos(todos);
	}, [todos]);

	// Other tabs write the same storage key. Without this, a tab left open keeps its stale list
	// and its next change overwrites whatever the other tabs saved in the meantime.
	useEffect(() => {
		const onStorage = (event: StorageEvent) => {
			if (event.storageArea !== localStorage) return;
			// key is null when another tab called localStorage.clear().
			if (event.key !== STORAGE_KEY && event.key !== null) return;
			dispatch({ type: 'sync', todos: parseTodos(event.newValue) });
		};
		window.addEventListener('storage', onStorage);
		return () => { window.removeEventListener('storage', onStorage); };
	}, []);

	// dispatch is stable, so these callbacks never change and memo'd children skip re-renders.
	const addTodo = useCallback((text: string) => { dispatch({ type: 'add', text }); }, []);
	const remove = useCallback((id: string) => { dispatch({ type: 'remove', id }); }, []);
	const toggle = useCallback((id: string) => { dispatch({ type: 'toggle', id }); }, []);
	const editTodo = useCallback((id: string, isEditable: boolean) => { dispatch({ type: 'setEditable', id, isEditable }); }, []);
	const handleSave = useCallback((id: string, text: string) => { dispatch({ type: 'save', id, text }); }, []);

	const activeTodos = todos.filter((todo) => todo.status === ACTIVE).length;
	const completedTodos = todos.length - activeTodos;

	return (
		<div>
			<Title />
			<TodoForm addTodo={addTodo} />
			<TodoList
				todos={todos}
				remove={remove}
				handleStatus={toggle}
				activeTodos={activeTodos}
				completedTodos={completedTodos}
				editTodo={editTodo}
				handleSave={handleSave}
			/>
		</div>
	);
});
