import { memo, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { TodoList } from './todo-list';
import { Title } from './title';
import { TodoForm } from './todo-form';
import { TodoFilters } from './todo-filters';
import { TodoSearch } from './todo-search';
import { UndoToast } from './undo-toast';
import { Icon } from './icons';
import { useToday } from './use-today';
import { isLetter, isTyping } from './keys';
import { TodoViewOptions } from './todo-view-options';
import { addInterval, describeDue, dateFromISO } from './dates';
import {
	ACTIVE,
	STORAGE_KEY,
	allTags,
	filterTodos,
	isDueBy,
	isOverdue,
	loadTodos,
	parseTodos,
	removedBy,
	saveTodos,
	sortTodos,
	todosReducer,
	UPCOMING_DAYS,
	type Filter,
	type Todo,
	type TodoAction,
	type TodoFields,
	normalizeTag,
} from './todos';
import { useSort } from './use-sort';
import { BackupPanel } from './backup-panel';
import { useReminders } from './reminders';
import { usePersistentStorage } from './use-persistent-storage';
import type { CloudBackend } from './cloud';
import { syncSummary, useCloudSync } from './use-cloud-sync';
import { SyncPanel } from './sync-panel';
import { AppMenu } from './app-menu';
import { BulkBar } from './bulk-bar';
import { UpcomingList } from './upcoming-list';
import { CalendarPanel } from './calendar-panel';
import { readLaunch, withoutLaunch } from './launch';

export const UNDO_TIMEOUT_MS = 6000;

interface Undo {
	/** Shown in the toast. */
	message: string;
	/** Dispatched to undo. */
	action: TodoAction;
	/** Announced once undone. */
	undone: string;
	/** The row to focus once undone, if any. */
	focusId: string | null;
}

export const Board = memo(function Board({ cloud = null }: { cloud?: CloudBackend | null }) {
	const [todos, dispatch] = useReducer(todosReducer, undefined, loadTodos);
	const today = useToday();
	const todayRef = useRef(today);
	useLayoutEffect(() => {
		todayRef.current = today;
	}, [today]);
	const newTodoRef = useRef<HTMLInputElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	// Opened from a home-screen shortcut, or with something shared from another app.
	const [launch] = useState(() => readLaunch(window.location.href));
	// The view filter and search are UI state only: they are not saved, so a reload shows everything.
	const [filter, setFilter] = useState<Filter>(launch.filter ?? 'All');
	const [query, setQuery] = useState('');
	const [tag, setTag] = useState<string | null>(null);
	const [sort, setSort] = useSort();
	const [undo, setUndo] = useState<Undo | null>(null);
	// Selection mode: the row checkboxes select todos for the bulk bar. UI state only.
	const [selecting, setSelecting] = useState(false);
	const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
	const selectButtonRef = useRef<HTMLButtonElement>(null);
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

	useEffect(() => {
		// Take the shortcut or share out of the address, so a reload does not repeat it.
		const clean = withoutLaunch(window.location.href);
		if (clean !== window.location.href) window.history.replaceState(window.history.state, '', clean);
		if (launch.focusNew) newTodoRef.current?.focus();
	}, [launch]);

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
		dispatch(current.action);
		focusAfterUndo.current = current.focusId;
		setUndo(null);
		setAnnouncement(current.undone);
	}, []);

	useLayoutEffect(() => {
		const id = focusAfterUndo.current;
		if (id === null) return;
		focusAfterUndo.current = null;
		const row = Array.from(document.querySelectorAll<HTMLElement>('.TodoItem')).find((item) => item.dataset.id === id);
		const target = row?.querySelector('input') ?? newTodoRef.current;
		target?.focus();
	}, [todos]);

	const stopSelecting = useCallback(() => {
		setSelecting(false);
		setSelected(new Set());
		selectButtonRef.current?.focus();
	}, []);
	const startSelecting = useCallback(() => {
		setSelected(new Set());
		setSelecting(true);
	}, []);
	const select = useCallback((id: string) => {
		setSelected((current) => {
			const next = new Set(current);
			if (!next.delete(id)) next.add(id);
			return next;
		});
	}, []);

	// Esc leaves selection mode, unless it is closing something else first.
	useEffect(() => {
		if (!selecting) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) return;
			if (event.target instanceof HTMLInputElement && event.target.type === 'text') return;
			stopSelecting();
		};
		window.addEventListener('keydown', onKeyDown);
		return () => { window.removeEventListener('keydown', onKeyDown); };
	}, [selecting, stopSelecting]);

	// Keyboard shortcuts, ignored while typing in a field.
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented || isTyping(event.target)) return;
			const mod = event.ctrlKey || event.metaKey;
			if (mod && !event.shiftKey && !event.altKey && isLetter(event, 'z')) {
				event.preventDefault();
				undoRemove();
				return;
			}
			if (mod || event.altKey) return;
			if (isLetter(event, 'n')) {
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
		if (text !== undefined) {
			setUndo({ message: `Deleted "${text}"`, action: { type: 'restore', removed }, undone: 'Todo restored.', focusId: id });
		}
	}, []);
	const toggle = useCallback((id: string) => {
		const before = todosRef.current.find((todo) => todo.id === id);
		const day = todayRef.current;
		dispatch({ type: 'toggle', id, today: day });
		// Checking off a repeating todo moves it to its next date rather than completing it: say
		// where it went, and offer to take it back.
		if (before?.status === ACTIVE && before.repeat !== 'none') {
			const next = todosReducer([before], { type: 'toggle', id, today: day })[0]?.due;
			const when = next ? describeDue(next, dateFromISO(day)).label : '';
			setUndo({ message: `"${before.text}" next due ${when}`, action: { type: 'put', todo: before }, undone: 'Todo moved back.', focusId: id });
		}
	}, []);
	const editTodo = useCallback((id: string, isEditable: boolean) => { dispatch({ type: 'setEditable', id, isEditable }); }, []);
	const handleSave = useCallback((id: string, fields: TodoFields) => { dispatch({ type: 'save', id, ...fields }); }, []);
	const move = useCallback((id: string, targetId: string) => { dispatch({ type: 'move', id, targetId }); }, []);

	/** Moves todos to a new date, offering Undo, and keeps focus on the first one's row if it stays. */
	const rescheduleMany = useCallback((ids: string[], due: string) => {
		const moved = todosRef.current.filter((todo) => ids.includes(todo.id));
		const first = moved[0];
		if (!first) return;
		dispatch({ type: 'reschedule', dues: Object.fromEntries(moved.map((todo) => [todo.id, due])) });
		const when = due === todayRef.current ? 'today' : 'tomorrow';
		const what = moved.length === 1 ? `"${first.text}"` : `${String(moved.length)} todos`;
		focusAfterUndo.current = first.id;
		setAnnouncement(`Moved ${what} to ${when}.`);
		setUndo({
			message: `Moved ${what} to ${when}`,
			action: { type: 'reschedule', dues: Object.fromEntries(moved.map((todo) => [todo.id, todo.due])) },
			undone: moved.length === 1 ? 'Due date restored.' : 'Due dates restored.',
			focusId: first.id,
		});
	}, []);
	const toggleSubtask = useCallback((id: string, subtaskId: string) => { dispatch({ type: 'toggleSubtask', id, subtaskId }); }, []);
	const reschedule = useCallback((id: string, due: string) => { rescheduleMany([id], due); }, [rescheduleMany]);
	const clearCompleted = useCallback(() => {
		const removed = removedBy(todosRef.current, { type: 'clearCompleted' });
		dispatch({ type: 'clearCompleted' });
		if (removed.length > 0) {
			setUndo({
				message: `Cleared ${String(removed.length)} completed ${removed.length === 1 ? 'todo' : 'todos'}`,
				action: { type: 'restore', removed },
				undone: removed.length === 1 ? 'Todo restored.' : `${String(removed.length)} todos restored.`,
				focusId: removed[0]?.todo.id ?? null,
			});
		}
	}, []);
	const importTodos = useCallback((imported: Todo[], skipped: number) => {
		const previous = todosRef.current;
		dispatch({ type: 'replace', todos: imported });
		const count = `${String(imported.length)} ${imported.length === 1 ? 'todo' : 'todos'}`;
		setUndo({
			message: `Imported ${count}${skipped > 0 ? ` (${String(skipped)} unreadable skipped)` : ''}`,
			action: { type: 'replace', todos: previous },
			undone: 'Import undone.',
			focusId: null,
		});
	}, []);
	const focusNewTodo = useCallback(() => { newTodoRef.current?.focus(); }, []);
	const dismissUndo = useCallback(() => { setUndo(null); }, []);

	const storage = usePersistentStorage(todos.length > 0);
	const sync = useCloudSync(cloud, todos, dispatch);
	const reminders = useReminders(todos, today, { backend: cloud, userId: sync.user === undefined ? undefined : sync.user?.id ?? null });

	const activeTodos = todos.filter((todo) => todo.status === ACTIVE).length;
	const completedTodos = todos.length - activeTodos;
	const percentDone = todos.length === 0 ? 0 : Math.round((completedTodos / todos.length) * 100);
	const tags = allTags(todos);
	// A tag filter whose last todo was retagged or deleted shows everything again.
	const activeTag = tag !== null && tags.includes(tag) ? tag : null;
	const trimmedQuery = query.trim();
	const tagged = activeTag ? ` tagged #${activeTag}` : '';
	const dueTodos = todos.filter((todo) => isDueBy(todo, today));
	const overdueIds = dueTodos.filter((todo) => isOverdue(todo, today)).map((todo) => todo.id);
	const byDate = filter === 'Today' || filter === 'Upcoming';
	const kind = filter === 'All' || byDate ? '' : `${filter.toLowerCase()} `;
	const scope = filter === 'Today' ? ' due today' : filter === 'Upcoming' ? ` due in the next ${String(UPCOMING_DAYS)} days` : '';
	const emptyMessage = trimmedQuery
		? `No ${kind}todos${scope}${tagged} match "${trimmedQuery}".`
		: byDate && !activeTag ? `Nothing due${filter === 'Today' ? ' today' : scope.replace(' due', '')}.` : `No ${kind}todos${scope}${tagged}.`;
	// Today and Upcoming go by date, whatever order the list is in.
	const viewSort = byDate && sort === 'manual' ? 'due' : sort;
	const shown = sortTodos(filterTodos(todos, filter, query, activeTag, today), viewSort);
	// Bulk actions apply to the selected todos still on screen, never to ones a filter hides.
	const chosen = shown.filter((todo) => selected.has(todo.id));
	const chosenIds = chosen.map((todo) => todo.id);
	const what = chosen.length === 1 ? `"${chosen[0]?.text ?? ''}"` : `${String(chosen.length)} todos`;

	const bulkComplete = () => {
		const changed = chosen.filter((todo) => todo.status === ACTIVE);
		if (changed.length === 0) return;
		dispatch({ type: 'completeMany', ids: changed.map((todo) => todo.id), today });
		setAnnouncement(`Completed ${what}.`);
		setUndo({ message: `Completed ${what}`, action: { type: 'putMany', todos: changed }, undone: 'Todos put back.', focusId: null });
	};
	const bulkMove = (when: 'today' | 'tomorrow') => {
		rescheduleMany(chosenIds, when === 'today' ? today : addInterval(today, 'daily'));
	};
	const bulkTag = (raw: string) => {
		const tagName = normalizeTag(raw);
		dispatch({ type: 'tagMany', ids: chosenIds, tag: tagName });
		setAnnouncement(`Tagged ${what} #${tagName}.`);
		setUndo({ message: `Tagged ${what} #${tagName}`, action: { type: 'putMany', todos: chosen }, undone: 'Tags put back.', focusId: null });
	};
	const bulkDelete = () => {
		const removed = removedBy(todos, { type: 'removeMany', ids: chosenIds });
		dispatch({ type: 'removeMany', ids: chosenIds });
		setAnnouncement(`Deleted ${what}.`);
		setUndo({ message: `Deleted ${what}`, action: { type: 'restore', removed }, undone: 'Todos restored.', focusId: chosenIds[0] ?? null });
		stopSelecting();
	};

	return (
		<div className="Board">
			<Title today={today}>
				<AppMenu
					{...(cloud ? syncSummary(sync) : { label: 'Backup and reminders' })}
					title={cloud ? 'Sync and backup' : 'Backup and reminders'}
					icon={cloud ? 'cloud' : 'more'}
				>
					{cloud && <SyncPanel cloud={sync} />}
					{cloud && sync.user && <CalendarPanel key={sync.user.id} backend={cloud} announce={setAnnouncement} />}
					<BackupPanel
						todos={todos}
						today={today}
						onImport={importTodos}
						announce={setAnnouncement}
						storage={storage}
						reminders={reminders}
					/>
				</AppMenu>
			</Title>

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

			<TodoForm addTodo={addTodo} today={today} inputRef={newTodoRef} initialText={launch.shared ?? ''} />

			<div className="Toolbar">
				<TodoFilters filter={filter} setFilter={setFilter} counts={{ Today: dueTodos.length }} />
				<TodoSearch query={query} setQuery={setQuery} inputRef={searchRef} />
			</div>
			<TodoViewOptions sort={sort} setSort={setSort} tags={tags} tag={activeTag} setTag={setTag}>
				{todos.length > 0 && (
					<button
						ref={selectButtonRef}
						type="button"
						className="Field ViewOptions-select"
						aria-pressed={selecting}
						onClick={selecting ? stopSelecting : startSelecting}
					>
						<Icon name="check" width={15} height={15} />
						Select
					</button>
				)}
			</TodoViewOptions>
			{selecting && (
				<BulkBar
					count={chosen.length}
					shown={shown.length}
					selectAll={() => { setSelected(new Set(shown.map((todo) => todo.id))); }}
					selectNone={() => { setSelected(new Set()); }}
					complete={bulkComplete}
					moveTo={bulkMove}
					addTag={bulkTag}
					remove={bulkDelete}
					done={stopSelecting}
				/>
			)}

			<section className="Card ListCard" aria-label="Todos">
				{todos.length === 0 ? (
					<div className="EmptyState">
						<Icon name="sparkle" width={28} height={28} />
						<p className="EmptyState-title">Nothing on your list</p>
						<p className="EmptyState-text">Add a task above to get started.</p>
					</div>
				) : (
					<>
					{byDate && overdueIds.length > 0 && (
						<div className="OverdueBar">
							<span>{overdueIds.length} overdue</span>
							<button type="button" className="Button Button--ghost Button--small" onClick={() => { rescheduleMany(overdueIds, today); }}>
								Move all to today
							</button>
						</div>
					)}
					{(() => {
						const listProps = {
							today,
							selecting,
							selected,
							select,
							remove,
							handleStatus: toggle,
							editTodo,
							handleSave,
							reschedule,
							toggleSubtask,
							focusNewTodo,
							move,
							announce: setAnnouncement,
						};
						return filter === 'Upcoming'
							? <UpcomingList {...listProps} todos={shown} emptyMessage={emptyMessage} />
							: <TodoList {...listProps} todos={shown} canReorder={viewSort === 'manual'} emptyMessage={emptyMessage} />;
					})()}
					</>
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
				{viewSort === 'manual' && filter !== 'Upcoming' && <span><kbd>Alt</kbd> <kbd>↑</kbd> <kbd>↓</kbd> reorder</span>}
				<span><kbd>Ctrl</kbd> <kbd>Z</kbd> undo</span>
			</p>

			<UndoToast undo={undo} onUndo={undoRemove} onDismiss={dismissUndo} />
			<p className="sr-only" role="status" aria-live="polite">{announcement}</p>
		</div>
	);
});
