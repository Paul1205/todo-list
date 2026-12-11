import { memo, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { TodoList } from './todo-list';
import { Title } from './title';
import { TodoForm } from './todo-form';
import { TodoFilters } from './todo-filters';
import { Icon } from './icons';
import { ACTIVE, STORAGE_KEY, filterTodos, loadTodos, parseTodos, saveTodos, todosReducer, type Filter } from './todos';

export const Board = memo(function Board() {
	const [todos, dispatch] = useReducer(todosReducer, undefined, loadTodos);
	const newTodoRef = useRef<HTMLInputElement>(null);
	// The view filter is UI state only: it is not saved, so a reload always shows All.
	const [filter, setFilter] = useState<Filter>('All');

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
	const clearCompleted = useCallback(() => { dispatch({ type: 'clearCompleted' }); }, []);
	const focusNewTodo = useCallback(() => { newTodoRef.current?.focus(); }, []);

	const activeTodos = todos.filter((todo) => todo.status === ACTIVE).length;
	const completedTodos = todos.length - activeTodos;
	const percentDone = todos.length === 0 ? 0 : Math.round((completedTodos / todos.length) * 100);

	return (
		<div className="Board">
			<Title />

			<div className="Progress">
				<div
					className="Progress-track"
					role="progressbar"
					aria-label="Todos completed"
					aria-valuemin={0}
					aria-valuemax={todos.length}
					aria-valuenow={completedTodos}
					aria-valuetext={`${String(completedTodos)} of ${String(todos.length)} done`}
				>
					<div className="Progress-bar" style={{ width: `${String(percentDone)}%` }} />
				</div>
				<span className="Progress-label" aria-hidden="true">
					{completedTodos} of {todos.length} done
				</span>
			</div>

			<TodoForm addTodo={addTodo} inputRef={newTodoRef} />

			<div className="Toolbar">
				<TodoFilters filter={filter} setFilter={setFilter} />
			</div>

			<section className="Card ListCard" aria-label="Todos">
				{todos.length === 0 ? (
					<div className="EmptyState">
						<Icon name="sparkle" width={28} height={28} />
						<p className="EmptyState-title">Nothing on your list</p>
						<p className="EmptyState-text">Add a task above to get started.</p>
					</div>
				) : (
					<TodoList
						todos={filterTodos(todos, filter)}
						emptyMessage={`No ${filter.toLowerCase()} todos.`}
						remove={remove}
						handleStatus={toggle}
						editTodo={editTodo}
						handleSave={handleSave}
						focusNewTodo={focusNewTodo}
					/>
				)}
				<footer className="ListFooter">
					<p className="Counts">
						<span>{activeTodos} active</span>
						<span aria-hidden="true">·</span>
						<span>{completedTodos} completed</span>
					</p>
					<button type="button" className="Button Button--ghost Button--small" onClick={clearCompleted} disabled={completedTodos === 0}>
						Clear completed
					</button>
				</footer>
			</section>
		</div>
	);
});
