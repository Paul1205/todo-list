import { memo, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { TodoList } from './todo-list';
import { Title } from './title';
import { TodoForm } from './todo-form';
import { TodoFilters } from './todo-filters';
import { TodoSearch } from './todo-search';
import { UndoToast } from './undo-toast';
import { Icon } from './icons';
import {
	ACTIVE,
	STORAGE_KEY,
	filterTodos,
	loadTodos,
	parseTodos,
	removedBy,
	saveTodos,
	todosReducer,
	type Filter,
	type RemovedTodo,
	type TodoFields,
} from './todos';

export const UNDO_TIMEOUT_MS = 6000;

interface Undo {
	message: string;
	removed: RemovedTodo[];
}

/** True when a key press is going into a text field, where shortcuts must not fire. */
function isTyping(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)
	);
}

export const Board = memo(function Board() {
	const [todos, dispatch] = useReducer(todosReducer, undefined, loadTodos);
	const newTodoRef = useRef<HTMLInputElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	// The view filter and search are UI state only: they are not saved, so a reload shows everything.
	const [filter, setFilter] = useState<Filter>('All');
	const [query, setQuery] = useState('');
	const [undo, setUndo] = useState<Undo | null>(null);
	const [announcement, setAnnouncement] = useState('');
	// The current list, for callbacks that must stay stable for memo'd rows.
	const todosRef = useRef(todos);
	useLayoutEffect(() => {
		todosRef.current = todos;
	}, [todos]);
	// After Undo, focus the first restored row (or the new-todo input if a filter hides it).
	const focusAfterUndo = useRef<string | null>(null);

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

	// The undo offer expires.
	useEffect(() => {
		if (!undo) return;
		const timer = window.setTimeout(() => { setUndo(null); }, UNDO_TIMEOUT_MS);
		return () => { window.clearTimeout(timer); };
	}, [undo]);

	const undoRef = useRef(undo);
	useLayoutEffect(() => {
		undoRef.current = undo;
	}, [undo]);

	const undoRemove = useCallback(() => {
		const current = undoRef.current;
		if (!current) return;
		undoRef.current = null;
		dispatch({ type: 'restore', removed: current.removed });
		focusAfterUndo.current = current.removed[0]?.todo.id ?? null;
		setUndo(null);
		setAnnouncement(current.removed.length === 1 ? 'Todo restored.' : `${String(current.removed.length)} todos restored.`);
	}, []);

	useLayoutEffect(() => {
		const id = focusAfterUndo.current;
		if (id === null) return;
		focusAfterUndo.current = null;
		const row = Array.from(document.querySelectorAll<HTMLElement>('.TodoItem')).find((item) => item.dataset.id === id);
		const target = row?.querySelector('input') ?? newTodoRef.current;
		target?.focus();
	}, [todos]);

	// Keyboard shortcuts, ignored while typing in a field.
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented || isTyping(event.target)) return;
			const mod = event.ctrlKey || event.metaKey;
			if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z') {
				event.preventDefault();
				undoRemove();
				return;
			}
			if (mod || event.altKey) return;
			if (event.key === 'n' || event.key === 'N') {
				event.preventDefault();
				newTodoRef.current?.focus();
			} else if (event.key === '/') {
				event.preventDefault();
				searchRef.current?.focus();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => { window.removeEventListener('keydown', onKeyDown); };
	}, [undoRemove]);

	// dispatch is stable, so these callbacks never change and memo'd children skip re-renders.
	const addTodo = useCallback((fields: TodoFields) => { dispatch({ type: 'add', ...fields }); }, []);
	const remove = useCallback((id: string) => {
		const removed = removedBy(todosRef.current, { type: 'remove', id });
		const text = removed[0]?.todo.text;
		dispatch({ type: 'remove', id });
		if (text !== undefined) setUndo({ message: `Deleted "${text}"`, removed });
	}, []);
	const toggle = useCallback((id: string) => { dispatch({ type: 'toggle', id }); }, []);
	const editTodo = useCallback((id: string, isEditable: boolean) => { dispatch({ type: 'setEditable', id, isEditable }); }, []);
	const handleSave = useCallback((id: string, fields: TodoFields) => { dispatch({ type: 'save', id, ...fields }); }, []);
	const move = useCallback((id: string, targetId: string) => { dispatch({ type: 'move', id, targetId }); }, []);
	const clearCompleted = useCallback(() => {
		const removed = removedBy(todosRef.current, { type: 'clearCompleted' });
		dispatch({ type: 'clearCompleted' });
		if (removed.length > 0) {
			setUndo({ message: `Cleared ${String(removed.length)} completed ${removed.length === 1 ? 'todo' : 'todos'}`, removed });
		}
	}, []);
	const focusNewTodo = useCallback(() => { newTodoRef.current?.focus(); }, []);
	const dismissUndo = useCallback(() => { setUndo(null); }, []);

	const activeTodos = todos.filter((todo) => todo.status === ACTIVE).length;
	const completedTodos = todos.length - activeTodos;
	const percentDone = todos.length === 0 ? 0 : Math.round((completedTodos / todos.length) * 100);
	const trimmedQuery = query.trim();
	const emptyMessage = trimmedQuery
		? `No ${filter === 'All' ? '' : `${filter.toLowerCase()} `}todos match "${trimmedQuery}".`
		: `No ${filter.toLowerCase()} todos.`;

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
				<TodoSearch query={query} setQuery={setQuery} inputRef={searchRef} />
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
						todos={filterTodos(todos, filter, query)}
						emptyMessage={emptyMessage}
						remove={remove}
						handleStatus={toggle}
						editTodo={editTodo}
						handleSave={handleSave}
						focusNewTodo={focusNewTodo}
						move={move}
						announce={setAnnouncement}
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

			<p className="Shortcuts">
				<span><kbd>N</kbd> new task</span>
				<span><kbd>/</kbd> search</span>
				<span><kbd>Alt</kbd> <kbd>↑</kbd> <kbd>↓</kbd> reorder</span>
				<span><kbd>Ctrl</kbd> <kbd>Z</kbd> undo delete</span>
			</p>

			<UndoToast undo={undo} onUndo={undoRemove} onDismiss={dismissUndo} />
			<p className="sr-only" role="status" aria-live="polite">{announcement}</p>
		</div>
	);
});
