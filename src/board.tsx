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
	COMPLETED,
	STORAGE_KEY,
	allTags,
	deletedTodos,
	doneLately,
	dueNow,
	filterTodos,
	isLive,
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
import { forgetSharedList, sharedKey, type CloudBackend } from './cloud';
import { ListSwitcher, OWN_LIST } from './list-switcher';
import { SharingPanel } from './sharing-panel';
import { InstallPanel } from './install-panel';
import { loadPendingInvite, savePendingInvite, useSharedLists } from './use-shared-lists';
import { syncSummary, useCloudSync } from './use-cloud-sync';
import { SyncPanel } from './sync-panel';
import { AppMenu } from './app-menu';
import { BulkBar } from './bulk-bar';
import { DayList } from './day-list';
import { TrashList } from './trash-list';
import { ShortcutsHelp } from './shortcuts-help';
import { useAppBadge } from './use-app-badge';
import { CalendarPanel } from './calendar-panel';
import { VersionsPanel } from './versions-panel';
import { readLaunch, withoutLaunch } from './launch';

export const UNDO_TIMEOUT_MS = 6000;

/** The Completed view counts what was done in this many days. */
const REVIEW_DAYS = 7;

function reviewText(count: number): string {
	if (count === 0) return `Nothing done in the last ${String(REVIEW_DAYS)} days yet.`;
	return `${String(count)} ${count === 1 ? 'task' : 'tasks'} done in the last ${String(REVIEW_DAYS)} days, repeats included.`;
}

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

interface BoardProps {
	cloud?: CloudBackend | null;
	/** The shared list shown, or null (the default) for the user's own list. */
	listId?: string | null;
	/** Shows another list, optionally with something to tell the person there. */
	switchList?: (listId: string | null, options?: { notice?: string; focus?: boolean }) => void;
	/** Something to tell the person, carried over from the list shown before. */
	notice?: string | null;
	/** Put focus on the list's name, after switching to it from the list menu. */
	focusTitle?: boolean;
}

const noSwitch = () => undefined;

export const Board = memo(function Board({ cloud = null, listId = null, switchList = noSwitch, notice = null, focusTitle = false }: BoardProps) {
	// Each list is kept under its own key: the user's own list under STORAGE_KEY.
	const storageKey = listId === null ? STORAGE_KEY : sharedKey(listId);
	const [todos, dispatch] = useReducer(todosReducer, storageKey, loadTodos);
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
	// Recently deleted is shown in place of the list. UI state only.
	const [showTrash, setShowTrash] = useState(false);
	const trashButtonRef = useRef<HTMLButtonElement>(null);
	const [showKeys, setShowKeys] = useState(false);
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


	// What has been in Recently deleted for TRASH_DAYS goes for good: on opening, and each day.
	useEffect(() => {
		dispatch({ type: 'purgeExpired', now: new Date().toISOString() });
	}, [today]);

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
			if (event.key !== storageKey && event.key !== null) return;
			dispatch({ type: 'sync', todos: parseTodos(event.key === null ? null : event.newValue) });
		};
		window.addEventListener('storage', onStorage);
		return () => { window.removeEventListener('storage', onStorage); };
	}, [storageKey]);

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
			} else if (event.key === '?') {
				event.preventDefault();
				setShowKeys((shown) => !shown);
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => { window.removeEventListener('keydown', onKeyDown); };
	}, [undoRemove]);

	// dispatch is stable, so these callbacks never change and memo'd children skip re-renders.
	const addTodo = useCallback((fields: TodoFields) => { dispatch({ type: 'add', ...fields }); }, []);
	const remove = useCallback((id: string) => {
		const before = todosRef.current.find((todo) => todo.id === id);
		dispatch({ type: 'remove', id });
		if (before) {
			setUndo({ message: `Deleted "${before.text}"`, action: { type: 'undelete', ids: [id] }, undone: 'Todo restored.', focusId: id });
		}
	}, []);
	const skip = useCallback((id: string) => {
		const before = todosRef.current.find((todo) => todo.id === id);
		if (before?.repeat === 'none' || before?.status !== ACTIVE) return;
		const day = todayRef.current;
		dispatch({ type: 'skipMany', ids: [id], today: day });
		const next = todosReducer([before], { type: 'skipMany', ids: [id], today: day })[0]?.due;
		const when = next ? describeDue(next, dateFromISO(day)).label : '';
		setAnnouncement(`Skipped "${before.text}", next due ${when}.`);
		setUndo({ message: `Skipped "${before.text}", next due ${when}`, action: { type: 'put', todo: before }, undone: 'Todo moved back.', focusId: id });
	}, []);
	const undelete = useCallback((ids: string[]) => {
		dispatch({ type: 'undelete', ids });
		setAnnouncement(ids.length === 1 ? 'Todo restored.' : `${String(ids.length)} todos restored.`);
	}, []);
	const purge = useCallback((ids: string[]) => {
		const removed = removedBy(todosRef.current, ids);
		dispatch({ type: 'purge', ids });
		const what = removed.length === 1 ? `"${removed[0]?.todo.text ?? ''}"` : `${String(removed.length)} todos`;
		setAnnouncement(`Deleted ${what} for good.`);
		setUndo({ message: `Deleted ${what} for good`, action: { type: 'restore', removed }, undone: 'Put back in Recently deleted.', focusId: null });
	}, []);
	const closeTrash = useCallback(() => {
		setShowTrash(false);
		// The button that opened it comes back with the list: focus it once it has rendered.
		requestAnimationFrame(() => { trashButtonRef.current?.focus(); });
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
		const cleared = todosRef.current.filter((todo) => isLive(todo) && todo.status === COMPLETED);
		dispatch({ type: 'clearCompleted' });
		if (cleared.length > 0) {
			setUndo({
				message: `Cleared ${String(cleared.length)} completed ${cleared.length === 1 ? 'todo' : 'todos'}`,
				action: { type: 'undelete', ids: cleared.map((todo) => todo.id) },
				undone: cleared.length === 1 ? 'Todo restored.' : `${String(cleared.length)} todos restored.`,
				focusId: cleared[0]?.id ?? null,
			});
		}
	}, []);

	// Shortcuts for the row that has focus (J and K: the next or previous row). X checks it off, E
	// edits it, S skips it, T moves it to today, Delete deletes it. Typing in a field is left alone.
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented || isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
			const rows = Array.from(document.querySelectorAll<HTMLElement>('.ListCard .TodoItem:not(.isEditing)'));
			const focused = document.activeElement;
			const index = rows.findIndex((item) => focused !== null && item.contains(focused));
			const key = event.key.toLowerCase();
			if (key === 'j' || key === 'k') {
				const down = key === 'j';
				const target = rows[index === -1 ? (down ? 0 : rows.length - 1) : index + (down ? 1 : -1)];
				if (!target) return;
				event.preventDefault();
				target.querySelector<HTMLElement>('.TodoContent input')?.focus();
				return;
			}
			const row = rows[index];
			if (!row) return;
			const press = (action: string) => row.querySelector<HTMLElement>(`[data-action="${action}"]`)?.click();
			if (key === 'x') row.querySelector<HTMLElement>('.TodoContent input')?.click();
			else if (key === 'e') press('edit');
			else if (key === 's') press('skip');
			else if (key === 't' && row.dataset.id) rescheduleMany([row.dataset.id], todayRef.current);
			else if (event.key === 'Delete') press('delete');
			else return;
			event.preventDefault();
		};
		window.addEventListener('keydown', onKeyDown);
		return () => { window.removeEventListener('keydown', onKeyDown); };
	}, [rescheduleMany]);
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
	const restoreVersion = useCallback((restored: Todo[], label: string) => {
		const previous = todosRef.current;
		dispatch({ type: 'replace', todos: restored });
		const when = label.startsWith('Today') ? label.toLowerCase() : `on ${label}`;
		setAnnouncement(`Restored the list as it was ${when}.`);
		setUndo({ message: `Restored the list as it was ${when}`, action: { type: 'replace', todos: previous }, undone: 'Restore undone.', focusId: null });
	}, []);
	const focusNewTodo = useCallback(() => { newTodoRef.current?.focus(); }, []);
	const dismissUndo = useCallback(() => { setUndo(null); }, []);

	const storage = usePersistentStorage(todos.length > 0);
	const [message, setMessage] = useState<string | null>(notice);
	const listNameRef = useRef<string | null>(null);
	const onListGone = useCallback((gone: string) => {
		forgetSharedList(gone);
		const name = listNameRef.current;
		switchList(null, { notice: `You are no longer in ${name === null ? 'that shared list' : `"${name}"`}: you left it on another device, the owner removed you, or it was deleted.` });
	}, [switchList]);
	const sync = useCloudSync(cloud, todos, dispatch, { listId, onListGone });
	const userId = sync.user?.id ?? null;
	// Read when saving, not a reason to save: saving again when sign-in is checked could write
	// this tab's list over a newer one another tab saved meanwhile.
	const signedOutRef = useRef(false);
	useLayoutEffect(() => {
		signedOutRef.current = sync.user === null;
	}, [sync.user]);
	useEffect(() => {
		// Signed out, a shared list is no longer this device's to keep: signing out cleared it.
		if (listId !== null && signedOutRef.current) return;
		saveTodos(todos, storageKey);
	}, [todos, storageKey, listId]);
	const shared = useSharedLists(cloud, sync.user === undefined ? undefined : userId);
	const refreshLists = shared.refresh;
	const currentList = listId === null ? null : shared.lists.find((list) => list.id === listId) ?? null;
	useLayoutEffect(() => {
		if (currentList) listNameRef.current = currentList.name;
	}, [currentList]);
	// Reminders and the app's badge are for the user's own list, whichever list is on screen.
	const [ownTodos] = useState(() => (listId === null ? null : loadTodos()));
	const reminders = useReminders(ownTodos ?? todos, today, { backend: cloud, userId: sync.user === undefined ? undefined : userId });
	const listSwitcherRef = useRef<HTMLButtonElement>(null);

	// A shared list needs its account: signed out (here or in another tab), show the user's own.
	useEffect(() => {
		if (listId !== null && sync.user === null) switchList(null);
	}, [listId, sync.user, switchList]);

	// The server no longer lists it: left on another device, removed, or deleted.
	useEffect(() => {
		if (listId !== null && shared.fresh && !shared.fresh.some((list) => list.id === listId)) onListGone(listId);
	}, [listId, shared.fresh, onListGone]);

	// Once the list's name is on screen (it waits for the sign-in check).
	const focusTitlePending = useRef(focusTitle);
	useEffect(() => {
		if (!focusTitlePending.current || !listSwitcherRef.current) return;
		focusTitlePending.current = false;
		listSwitcherRef.current.focus();
	});

	// An invite link: join once signed in (the invite waits in this tab until then).
	const [invite, setInvite] = useState(() => {
		const opened = launch.join ?? loadPendingInvite();
		if (opened !== null && cloud) savePendingInvite(opened);
		return cloud ? opened : null;
	});
	useEffect(() => {
		if (!cloud || !userId || invite === null) return;
		let active = true;
		cloud.joinSharedList(invite).then(
			async (joined) => {
				savePendingInvite(null);
				await refreshLists();
				if (!active) return;
				setInvite(null);
				switchList(joined, { notice: 'You joined this shared list. Everyone in it sees your changes.', focus: true });
			},
			(caught: unknown) => {
				if (!active) return;
				savePendingInvite(null);
				setInvite(null);
				setMessage(caught instanceof Error ? caught.message : 'Joining the shared list failed.');
			},
		);
		return () => { active = false; };
	}, [cloud, userId, invite, refreshLists, switchList]);

	const createList = useCallback(async (name: string) => {
		if (!cloud) return;
		const created = await cloud.createSharedList(name, []);
		await refreshLists();
		switchList(created, { focus: true, notice: `Made "${name}". Invite people from the menu at the top right.` });
	}, [cloud, refreshLists, switchList]);
	const listGoneByChoice = useCallback((said: string) => {
		if (listId !== null) forgetSharedList(listId);
		void refreshLists();
		switchList(null, { notice: said, focus: true });
	}, [listId, refreshLists, switchList]);

	const live = todos.filter(isLive);
	const deleted = deletedTodos(todos);
	const activeTodos = live.filter((todo) => todo.status === ACTIVE).length;
	const completedTodos = live.length - activeTodos;
	const percentDone = live.length === 0 ? 0 : Math.round((completedTodos / live.length) * 100);
	const tags = allTags(todos);
	// A tag filter whose last todo was retagged or deleted shows everything again.
	const activeTag = tag !== null && tags.includes(tag) ? tag : null;
	const trimmedQuery = query.trim();
	const tagged = activeTag ? ` tagged #${activeTag}` : '';
	const dueTodos = dueNow(todos, today);
	useAppBadge(ownTodos ? dueNow(ownTodos, today).length : dueTodos.length);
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
	const repeating = chosen.filter((todo) => todo.repeat !== 'none' && todo.status === ACTIVE);
	const bulkSkip = () => {
		if (repeating.length === 0) return;
		dispatch({ type: 'skipMany', ids: repeating.map((todo) => todo.id), today });
		const skipped = repeating.length === 1 ? `"${repeating[0]?.text ?? ''}"` : `${String(repeating.length)} todos`;
		setAnnouncement(`Skipped ${skipped} to the next date.`);
		setUndo({ message: `Skipped ${skipped}`, action: { type: 'putMany', todos: repeating }, undone: 'Todos moved back.', focusId: null });
	};
	const bulkDelete = () => {
		dispatch({ type: 'removeMany', ids: chosenIds });
		setAnnouncement(`Deleted ${what}.`);
		setUndo({ message: `Deleted ${what}`, action: { type: 'undelete', ids: chosenIds }, undone: 'Todos restored.', focusId: chosenIds[0] ?? null });
		stopSelecting();
	};

	return (
		<div className="Board">
			<Title
				today={today}
				heading={cloud && sync.user ? (
					<ListSwitcher
						name={listId === null ? OWN_LIST : currentList?.name ?? 'Shared list'}
						lists={shared.lists}
						currentId={listId}
						buttonRef={listSwitcherRef}
						onSwitch={(id) => { switchList(id, { focus: true }); }}
						onCreate={createList}
					/>
				) : undefined}
			>
				<AppMenu
					{...(cloud ? syncSummary(sync) : { label: 'Backup and reminders' })}
					title={cloud ? 'Sync and backup' : 'Backup and reminders'}
					icon={cloud ? 'cloud' : 'more'}
				>
					{cloud && <SyncPanel cloud={sync} />}
					{cloud && sync.user && currentList && (
						<SharingPanel
							key={currentList.id}
							backend={cloud}
							list={currentList}
							userId={sync.user.id}
							announce={setAnnouncement}
							onChanged={refreshLists}
							onGone={listGoneByChoice}
						/>
					)}
					{cloud && sync.user && <CalendarPanel key={sync.user.id} backend={cloud} announce={setAnnouncement} />}
					{cloud && sync.user && listId === null && <VersionsPanel key={`versions-${sync.user.id}`} backend={cloud} restore={restoreVersion} />}
					<BackupPanel
						todos={todos}
						today={today}
						onImport={importTodos}
						announce={setAnnouncement}
						storage={storage}
						reminders={reminders}
					/>
					<InstallPanel announce={setAnnouncement} />
				</AppMenu>
			</Title>

			{(message !== null || (invite !== null && sync.user === null)) && (
				<div className="Notice" role="status">
					<p className="Notice-text">
						{message ?? 'You were invited to a shared list. Sign in from the menu at the top right to join it.'}
					</p>
					<button
						type="button"
						className="IconButton"
						aria-label="Dismiss"
						onClick={() => {
							if (message === null) {
								savePendingInvite(null);
								setInvite(null);
							}
							setMessage(null);
						}}
					>
						<Icon name="x" width={16} height={16} />
					</button>
				</div>
			)}

			<div className="Progress">
				<div
					className="Progress-track"
					role="progressbar"
					aria-label="Todos completed"
					aria-valuemin={0}
					aria-valuemax={live.length}
					aria-valuenow={completedTodos}
					aria-valuetext={`${String(completedTodos)} of ${String(live.length)} done`}
				>
					<div className="Progress-bar" style={{ width: `${String(percentDone)}%` }} />
				</div>
				<span className="Progress-label" aria-hidden="true">
					{completedTodos} of {live.length} done
				</span>
			</div>

			<TodoForm addTodo={addTodo} today={today} inputRef={newTodoRef} initialText={launch.shared ?? ''} />

			<div className="Toolbar">
				<TodoFilters filter={filter} setFilter={setFilter} counts={{ Today: dueTodos.length }} />
				<TodoSearch query={query} setQuery={setQuery} inputRef={searchRef} />
			</div>
			<TodoViewOptions sort={sort} setSort={setSort} tags={tags} tag={activeTag} setTag={setTag}>
				{live.length > 0 && (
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
					{...(repeating.length > 0 ? { skip: bulkSkip } : {})}
					remove={bulkDelete}
					done={stopSelecting}
				/>
			)}

			<section className="Card ListCard" aria-label="Todos">
				{showTrash ? (
					<TrashList todos={deleted} today={today} restore={undelete} purge={purge} close={closeTrash} />
				) : live.length === 0 ? (
					<div className="EmptyState">
						<Icon name="sparkle" width={28} height={28} />
						<p className="EmptyState-title">Nothing on your list</p>
						<p className="EmptyState-text">Add a task above to get started.</p>
					</div>
				) : (
					<>
					{filter === 'Completed' && (
						<p className="ReviewBar">
							<Icon name="check" width={15} height={15} />
							{reviewText(doneLately(todos, today, REVIEW_DAYS))}
						</p>
					)}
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
							skip,
							toggleSubtask,
							focusNewTodo,
							move,
							announce: setAnnouncement,
						};
						if (filter === 'Upcoming' || (filter === 'Completed' && sort === 'manual')) {
							return <DayList {...listProps} todos={shown} emptyMessage={emptyMessage} by={filter === 'Upcoming' ? 'upcoming' : 'done'} />;
						}
						return <TodoList {...listProps} todos={shown} canReorder={viewSort === 'manual'} emptyMessage={emptyMessage} />;
					})()}
					</>
				)}
				{!showTrash && (
				<footer className="ListFooter">
					<p className="Counts">
						<span>{activeTodos} active</span>
						<span aria-hidden="true">·</span>
						<span>{completedTodos} completed</span>
					</p>
					<div className="ListFooter-actions">
						{deleted.length > 0 && (
							<button
								ref={trashButtonRef}
								type="button"
								className="Button Button--ghost Button--small"
								onClick={() => {
									if (selecting) stopSelecting();
									setShowTrash(true);
								}}
							>
								<Icon name="trash" width={15} height={15} />
								Recently deleted ({deleted.length})
							</button>
						)}
						<button type="button" className="Button Button--ghost Button--small" onClick={clearCompleted} disabled={completedTodos === 0}>
							Clear completed
						</button>
					</div>
				</footer>
				)}
			</section>

			<ShortcutsHelp open={showKeys} setOpen={setShowKeys} canReorder={viewSort === 'manual' && filter !== 'Upcoming'} />

			<UndoToast undo={undo} onUndo={undoRemove} onDismiss={dismissUndo} />
			<p className="sr-only" role="status" aria-live="polite">{announcement}</p>
		</div>
	);
});
