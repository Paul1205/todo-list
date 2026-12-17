import { addInterval, dateFromISO, todayISO } from './dates';
import { NO_REPEAT, advance, readRepeat, savedRepeat, type Repeat } from '../supabase/functions/_shared/repeat';
import { mergeTodos, sameTodos } from './merge';

export const STORAGE_KEY = 'todo-list.todos';

export const ACTIVE = 'Active';
export const COMPLETED = 'Completed';

export type TodoStatus = typeof ACTIVE | typeof COMPLETED;

export const PRIORITIES = ['none', 'low', 'medium', 'high'] as const;

export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABELS: Record<Priority, string> = {
	none: 'No priority',
	low: 'Low',
	medium: 'Medium',
	high: 'High',
};

export { REPEATS, MAX_EVERY, NO_REPEAT, describeRepeat, isRepeat, repeatUnit, type Repeat, type RepeatRule } from '../supabase/functions/_shared/repeat';

/** A step in a todo's checklist. */
export interface Subtask {
	id: string;
	text: string;
	done: boolean;
}

export const MAX_SUBTASKS = 50;
export const MAX_SUBTASK_LENGTH = 500;

/** What a todo is made of when it is added or edited. */
export interface TodoFields {
	text: string;
	priority: Priority;
	/** Local calendar date as YYYY-MM-DD, or null for no due date. */
	due: string | null;
	/** Local time of day as HH:MM (24-hour), or null for none. Only set when `due` is. */
	time: string | null;
	/** Local date as YYYY-MM-DD before which the todo stays out of the way, or null to show it now. */
	start: string | null;
	/** Free-form details, '' for none. */
	notes: string;
	/** Normalised tags (see normalizeTag), without the leading #. */
	tags: string[];
	/** Checking off a repeating todo moves it to its next due date instead of completing it. */
	repeat: Repeat;
	/** Every this many days, weeks, months or years (1 unless it repeats less often). */
	every: number;
	/** With a daily repeat: Monday to Friday only. */
	weekdaysOnly: boolean;
	/** The next date counts from when it was checked off, not from its due date. */
	afterDone: boolean;
	/** A checklist of steps; empty for none. */
	subtasks: Subtask[];
}

export const EMPTY_FIELDS: Omit<TodoFields, 'text'> = { priority: 'none', due: null, time: null, start: null, notes: '', tags: [], ...NO_REPEAT, subtasks: [] };

export const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 30;
export const MAX_NOTES_LENGTH = 10_000;

/** A tag as stored: lower case, no leading #, letters, digits, - and _ only. '' if nothing is left. */
export function normalizeTag(raw: string): string {
	return raw
		.trim()
		.replace(/^#+/, '')
		.toLocaleLowerCase()
		.replace(/[^\p{L}\p{N}_-]/gu, '')
		.slice(0, MAX_TAG_LENGTH);
}

/** Normalised, de-duplicated tags, at most MAX_TAGS. */
export function cleanTags(raw: readonly string[]): string[] {
	const tags: string[] = [];
	for (const tag of raw.map(normalizeTag)) {
		if (tag && !tags.includes(tag) && tags.length < MAX_TAGS) tags.push(tag);
	}
	return tags;
}

/** Tags typed into the tags field: separated by spaces or commas, with or without #. */
export function parseTagInput(input: string): string[] {
	return cleanTags(input.split(/[\s,]+/));
}

/**
 * Pulls #tags out of a new todo's text: "Buy milk #errands" becomes "Buy milk" tagged errands.
 * A text that is nothing but tags keeps its words, so a todo never ends up with no text.
 */
export function extractHashtags(input: string): { text: string; tags: string[] } {
	const found: string[] = [];
	const text = input
		.replace(/(^|\s)#([\p{L}\p{N}_-]+)(?=\s|$)/gu, (_match, space: string, tag: string) => {
			found.push(tag);
			return space;
		})
		.replace(/\s+/g, ' ')
		.trim();
	return { text: text || input.trim(), tags: cleanTags(found) };
}

export interface Todo extends TodoFields {
	id: string;
	status: TodoStatus;
	/** When it was checked off (an ISO timestamp), or null while it is to do. */
	completedAt: string | null;
	/** When a repeating todo was done, oldest first (ISO timestamps), at most MAX_HISTORY. */
	history: string[];
	/** When it was deleted (an ISO timestamp): it stays in Recently deleted until TRASH_DAYS later. */
	deletedAt: string | null;
	isEditable: boolean;
}

/** A new todo's state: to do, never done, not deleted. */
export const NEW_STATE = { status: ACTIVE, completedAt: null, history: [], deletedAt: null, isEditable: false } as const satisfies Omit<Todo, 'id' | keyof TodoFields>;

/** A todo taken out of the list for good, and where it was, so Undo can put it back. */
export interface RemovedTodo {
	todo: Todo;
	index: number;
}

/** The todos with these ids, and where they are, for Undo of deleting them for good. */
export function removedBy(todos: readonly Todo[], ids: readonly string[]): RemovedTodo[] {
	const wanted = new Set(ids);
	return todos.flatMap((todo, index) => (wanted.has(todo.id) ? [{ todo: { ...todo, isEditable: false }, index }] : []));
}

/** Deleted todos can be restored for this many days. */
export const TRASH_DAYS = 30;

/** How many completions of a repeating todo are remembered. */
export const MAX_HISTORY = 100;

/** Not deleted. Everything but Recently deleted shows only these. */
export function isLive(todo: Todo): boolean {
	return todo.deletedAt === null;
}

/** A todo to do that starts later: it stays out of Today, Upcoming and Active until then. */
export function isWaiting(todo: Todo, today: string): boolean {
	return todo.status === ACTIVE && todo.start !== null && todo.start > today;
}

/** The deleted todos, most recently deleted first. */
export function deletedTodos(todos: readonly Todo[]): Todo[] {
	return todos.filter((todo) => todo.deletedAt !== null).sort((a, b) => ((a.deletedAt ?? '') < (b.deletedAt ?? '') ? 1 : -1));
}

/** True once a deleted todo has been in Recently deleted for TRASH_DAYS. */
export function isExpired(todo: Todo, now: Date): boolean {
	return todo.deletedAt !== null && now.getTime() - Date.parse(todo.deletedAt) >= TRASH_DAYS * 86_400_000;
}

/**
 * `at` is the time of the change as an ISO timestamp (now, if left out): it dates completions and
 * deletions. `today` is the local date, needed to move a repeating todo to its next due date.
 */
export type TodoAction =
	| ({ type: 'add' } & TodoFields)
	/** Delete: the todos go to Recently deleted. */
	| { type: 'remove'; id: string; at?: string }
	| { type: 'removeMany'; ids: string[]; at?: string }
	/** Take todos out of Recently deleted, back into the list. */
	| { type: 'undelete'; ids: string[] }
	/** Delete for good. */
	| { type: 'purge'; ids: string[] }
	/** Put todos deleted for good back where they were (Undo). */
	| { type: 'restore'; removed: RemovedTodo[] }
	/** Delete for good what has been in Recently deleted for TRASH_DAYS. */
	| { type: 'purgeExpired'; now: string }
	/** Check off several todos at once; repeating ones move to their next date, as with toggle. */
	| { type: 'completeMany'; ids: string[]; today: string; at?: string }
	| { type: 'tagMany'; ids: string[]; tag: string }
	| { type: 'toggle'; id: string; today: string; at?: string }
	/** Move repeating todos to their next date without counting them as done. */
	| { type: 'skipMany'; ids: string[]; today: string }
	| { type: 'setEditable'; id: string; isEditable: boolean }
	| { type: 'toggleSubtask'; id: string; subtaskId: string }
	| ({ type: 'save'; id: string } & TodoFields)
	| { type: 'move'; id: string; targetId: string }
	/** New due dates by todo id, e.g. to move overdue todos to today, or to undo that. */
	| { type: 'reschedule'; dues: Record<string, string | null> }
	| { type: 'clearCompleted'; at?: string }
	| { type: 'sync'; todos: Todo[] }
	/** Put back one todo as it was, e.g. to undo checking off a repeating todo. */
	| { type: 'put'; todo: Todo }
	/** Put back several todos as they were, e.g. to undo a change made to a selection. */
	| { type: 'putMany'; todos: Todo[] }
	/** Replace the whole list, e.g. on import or when undoing an import. */
	| { type: 'replace'; todos: Todo[] }
	/**
	 * The synced list arrived from the server. `base` is the list that was sent, so changes made
	 * here while the request was out are merged in rather than lost.
	 */
	| { type: 'merge'; base: Todo[]; todos: Todo[] };

export const FILTERS = ['All', 'Today', 'Upcoming', 'Active', 'Completed'] as const;

/** Upcoming covers today and the days after it, this many in all. */
export const UPCOMING_DAYS = 7;

export type Filter = (typeof FILTERS)[number];

/** True when the search text appears in the todo's text, notes or tags ("#work" or "work"). */
function matches(todo: Todo, needle: string): boolean {
	if (!needle) return true;
	if (todo.text.toLocaleLowerCase().includes(needle) || todo.notes.toLocaleLowerCase().includes(needle)) return true;
	if (todo.subtasks.some((subtask) => subtask.text.toLocaleLowerCase().includes(needle))) return true;
	const tagNeedle = needle.replace(/^#/, '');
	return tagNeedle !== '' && todo.tags.some((tag) => tag.includes(tagNeedle));
}

/** An active todo due today or earlier: what the Today view shows. */
export function isDueBy(todo: Todo, today: string): boolean {
	// ISO dates compare correctly as strings.
	return todo.status === ACTIVE && todo.due !== null && todo.due <= today;
}

/** An active todo whose due date has passed. */
export function isOverdue(todo: Todo, today: string): boolean {
	return todo.status === ACTIVE && todo.due !== null && todo.due < today;
}

function inFilter(todo: Todo, filter: Filter, today: string): boolean {
	switch (filter) {
		case 'All':
			return true;
		case 'Today':
			return isDueBy(todo, today) && !isWaiting(todo, today);
		case 'Upcoming':
			return isDueBy(todo, addInterval(today, 'daily', UPCOMING_DAYS - 1)) && !isWaiting(todo, today);
		case 'Active':
			return todo.status === ACTIVE && !isWaiting(todo, today);
		case 'Completed':
			return todo.status === COMPLETED;
	}
}

/** What is due today or overdue, and has started: the Today count and the app icon's badge. */
export function dueNow(todos: readonly Todo[], today: string): Todo[] {
	return todos.filter((todo) => isLive(todo) && isDueBy(todo, today) && !isWaiting(todo, today));
}

/** The live todos a view shows. Deleted todos are only ever in Recently deleted. */
export function filterTodos(todos: Todo[], filter: Filter, query = '', tag: string | null = null, today = todayISO()): Todo[] {
	const needle = query.trim().toLocaleLowerCase();
	return todos.filter(
		(todo) =>
			isLive(todo) &&
			inFilter(todo, filter, today) &&
			(tag === null || todo.tags.includes(tag)) &&
			matches(todo, needle),
	);
}

/** A day in the Upcoming view and what is due on it; `date` is null for everything overdue. */
export interface DayGroup {
	date: string | null;
	todos: Todo[];
}

/**
 * Splits the Upcoming view by day: overdue first, then each date in order. Within a day the todos
 * keep the order they come in (the view's sort). Days with nothing due are left out.
 */
export function groupByDay(todos: readonly Todo[], today: string): DayGroup[] {
	const groups = new Map<string, DayGroup>();
	for (const todo of todos) {
		if (todo.due === null) continue;
		const key = todo.due < today ? 'overdue' : todo.due;
		const group = groups.get(key) ?? { date: key === 'overdue' ? null : key, todos: [] };
		group.todos.push(todo);
		groups.set(key, group);
	}
	// ISO dates sort as strings; overdue goes first.
	return [...groups.values()].sort((a, b) => (a.date === null ? -1 : b.date === null ? 1 : a.date < b.date ? -1 : 1));
}

/**
 * Splits the Completed view by the day each todo was done, latest first. Todos done before the
 * app recorded when (or with no date) come last, as Earlier (`date` null).
 */
export function groupByDone(todos: readonly Todo[]): DayGroup[] {
	const groups = new Map<string, DayGroup>();
	for (const todo of todos) {
		const key = todo.completedAt === null ? 'earlier' : todayISO(new Date(todo.completedAt));
		const group = groups.get(key) ?? { date: key === 'earlier' ? null : key, todos: [] };
		group.todos.push(todo);
		groups.set(key, group);
	}
	for (const group of groups.values()) group.todos.sort((a, b) => ((a.completedAt ?? '') < (b.completedAt ?? '') ? 1 : -1));
	return [...groups.values()].sort((a, b) => (a.date === null ? 1 : b.date === null ? -1 : a.date < b.date ? 1 : -1));
}

/** How many things were done in the `days` days up to today: completed todos and repeats. */
export function doneLately(todos: readonly Todo[], today: string, days: number): number {
	const since = dateFromISO(addInterval(today, 'daily', -(days - 1))).getTime();
	const recent = (at: string | null) => at !== null && Date.parse(at) >= since;
	return todos.filter(isLive).reduce((sum, todo) => sum + (recent(todo.completedAt) ? 1 : 0) + todo.history.filter(recent).length, 0);
}

/** Every tag in use, alphabetically. */
export function allTags(todos: Todo[]): string[] {
	return [...new Set(todos.filter(isLive).flatMap((todo) => todo.tags))].sort((a, b) => a.localeCompare(b));
}

export const SORTS = ['manual', 'due', 'priority'] as const;

export type Sort = (typeof SORTS)[number];

export const SORT_LABELS: Record<Sort, string> = {
	manual: 'My order',
	due: 'Due date',
	priority: 'Priority',
};

export function isSort(value: unknown): value is Sort {
	return SORTS.includes(value as Sort);
}

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2, none: 3 };

/** Earliest first; no due date last. */
function byDue(a: Todo, b: Todo): number {
	if (a.due === b.due) {
		// On the same day, todos with a time come first, earliest first.
		if (a.time === b.time) return 0;
		if (a.time === null) return 1;
		if (b.time === null) return -1;
		return a.time < b.time ? -1 : 1;
	}
	if (a.due === null) return 1;
	if (b.due === null) return -1;
	return a.due < b.due ? -1 : 1;
}

function byPriority(a: Todo, b: Todo): number {
	return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
}

/**
 * The todos in the chosen order. Sorting only changes the view: the saved order stays the user's
 * own, so switching back to "My order" restores it. Ties keep that order (the sort is stable).
 */
export function sortTodos(todos: Todo[], sort: Sort): Todo[] {
	if (sort === 'manual') return todos;
	const compare = sort === 'due'
		? (a: Todo, b: Todo) => byDue(a, b) || byPriority(a, b)
		: (a: Todo, b: Todo) => byPriority(a, b) || byDue(a, b);
	return [...todos].sort(compare);
}

/** A todo checked off at `at` on `today`: completed, or for a repeating one, on to its next date. */
function checkOff(todo: Todo, today: string, at: string): Todo {
	// A repeating todo is never completed: checking it off moves it to its next date, and its
	// checklist starts over for the next time.
	if (todo.repeat !== 'none') return { ...nextTime(todo, today), history: [...todo.history, at].slice(-MAX_HISTORY) };
	return { ...todo, status: COMPLETED, completedAt: at };
}

/** A repeating todo moved on to its next date, its checklist reset (done or skipped). */
function nextTime(todo: Todo, today: string): Todo {
	const subtasks = todo.subtasks.some((subtask) => subtask.done) ? todo.subtasks.map((subtask) => ({ ...subtask, done: false })) : todo.subtasks;
	return { ...todo, ...advance(todo, today), subtasks };
}

const stamp = (at: string | undefined) => at ?? new Date().toISOString();

export function todosReducer(todos: Todo[], action: TodoAction): Todo[] {
	switch (action.type) {
		case 'add':
			return [...todos, { id: crypto.randomUUID(), ...fieldsOf(action), ...NEW_STATE, history: [] }];
		case 'remove':
		case 'removeMany': {
			const ids = new Set(action.type === 'remove' ? [action.id] : action.ids);
			const at = stamp(action.at);
			return todos.map((todo) => (ids.has(todo.id) && todo.deletedAt === null ? { ...todo, deletedAt: at, isEditable: false } : todo));
		}
		case 'undelete': {
			const ids = new Set(action.ids);
			return todos.map((todo) => (ids.has(todo.id) && todo.deletedAt !== null ? { ...todo, deletedAt: null } : todo));
		}
		case 'purge': {
			const ids = new Set(action.ids);
			const next = todos.filter((todo) => !ids.has(todo.id) || todo.deletedAt === null);
			return next.length === todos.length ? todos : next;
		}
		case 'restore': {
			// Put each todo back at its old position (in ascending order, so earlier positions are
			// filled first). Skip any that came back another way, e.g. from another tab.
			const next = [...todos];
			const present = new Set(todos.map((todo) => todo.id));
			for (const { todo, index } of [...action.removed].sort((a, b) => a.index - b.index)) {
				if (!present.has(todo.id)) next.splice(Math.min(index, next.length), 0, todo);
			}
			return next;
		}
		case 'purgeExpired': {
			const now = new Date(action.now);
			const next = todos.filter((todo) => !isExpired(todo, now));
			return next.length === todos.length ? todos : next;
		}
		case 'completeMany': {
			const ids = new Set(action.ids);
			const at = stamp(action.at);
			return todos.map((todo) => (ids.has(todo.id) && todo.status === ACTIVE && isLive(todo) ? checkOff(todo, action.today, at) : todo));
		}
		case 'skipMany': {
			const ids = new Set(action.ids);
			return todos.map((todo) => (ids.has(todo.id) && todo.status === ACTIVE && todo.repeat !== 'none' && isLive(todo) ? nextTime(todo, action.today) : todo));
		}
		case 'tagMany': {
			const ids = new Set(action.ids);
			const [tag] = cleanTags([action.tag]);
			if (!tag) return todos;
			return todos.map((todo) =>
				ids.has(todo.id) && !todo.tags.includes(tag) && todo.tags.length < MAX_TAGS ? { ...todo, tags: [...todo.tags, tag] } : todo,
			);
		}
		case 'toggle':
			return todos.map((todo) => {
				if (todo.id !== action.id) return todo;
				if (todo.status === ACTIVE) return checkOff(todo, action.today, stamp(action.at));
				return { ...todo, status: ACTIVE, completedAt: null };
			});
		case 'reschedule':
			return todos.map((todo) => {
				const due = Object.hasOwn(action.dues, todo.id) ? action.dues[todo.id] : undefined;
				if (due === undefined || due === todo.due) return todo;
				return { ...todo, due, time: due === null ? null : todo.time };
			});
		case 'toggleSubtask':
			return todos.map((todo) =>
				todo.id === action.id
					? { ...todo, subtasks: todo.subtasks.map((subtask) => (subtask.id === action.subtaskId ? { ...subtask, done: !subtask.done } : subtask)) }
					: todo,
			);
		case 'setEditable':
			return todos.map((todo) =>
				todo.id === action.id ? { ...todo, isEditable: action.isEditable } : todo,
			);
		case 'save':
			return todos.map((todo) =>
				todo.id === action.id ? { ...todo, ...fieldsOf(action), isEditable: false } : todo,
			);
		case 'move': {
			// Take the todo out and put it where the target is: before the target when moving up,
			// after it when moving down.
			const from = todos.findIndex((todo) => todo.id === action.id);
			const to = todos.findIndex((todo) => todo.id === action.targetId);
			const moved = todos[from];
			if (!moved || to === -1 || from === to) return todos;
			const next = todos.filter((todo) => todo.id !== action.id);
			next.splice(to, 0, moved);
			return next;
		}
		case 'sync': {
			// Another tab saved newer data: take it, but keep a todo this tab is editing in edit mode.
			const editing = new Set(todos.filter((todo) => todo.isEditable).map((todo) => todo.id));
			return action.todos.map((todo) => (editing.has(todo.id) ? { ...todo, isEditable: true } : todo));
		}
		case 'clearCompleted': {
			const at = stamp(action.at);
			return todos.map((todo) => (todo.status === COMPLETED && todo.deletedAt === null ? { ...todo, deletedAt: at } : todo));
		}
		case 'put':
			return todos.map((todo) => (todo.id === action.todo.id ? { ...action.todo, isEditable: todo.isEditable } : todo));
		case 'putMany': {
			const byId = new Map(action.todos.map((todo) => [todo.id, todo]));
			return todos.map((todo) => {
				const old = byId.get(todo.id);
				return old ? { ...old, isEditable: todo.isEditable } : todo;
			});
		}
		case 'replace':
			return action.todos.map((todo) => ({ ...todo, isEditable: false }));
		case 'merge': {
			const merged = mergeTodos(action.base, todos, action.todos);
			return sameTodos(merged, todos) && merged.every((todo, i) => todo.isEditable === todos[i]?.isEditable) ? todos : merged;
		}
	}
}

function fieldsOf(fields: TodoFields): TodoFields {
	return {
		text: fields.text,
		priority: fields.priority,
		due: fields.due,
		time: fields.due !== null && fields.time !== null && TIME.test(fields.time) ? fields.time : null,
		start: fields.start !== null && DATE.test(fields.start) ? fields.start : null,
		notes: fields.notes,
		tags: cleanTags(fields.tags),
		...readRepeat({ ...fields }),
		subtasks: cleanSubtasks(fields.subtasks),
	};
}

/** Subtasks with text, trimmed and capped, without repeated ids, at most MAX_SUBTASKS. */
export function cleanSubtasks(raw: readonly unknown[]): Subtask[] {
	const seen = new Set<string>();
	const subtasks: Subtask[] = [];
	for (const value of raw) {
		if (subtasks.length >= MAX_SUBTASKS) break;
		if (typeof value !== 'object' || value === null) continue;
		const { id, text, done } = value as Record<string, unknown>;
		if (typeof id !== 'string' || typeof text !== 'string' || seen.has(id)) continue;
		const trimmed = text.trim().slice(0, MAX_SUBTASK_LENGTH);
		if (!trimmed) continue;
		seen.add(id);
		subtasks.push({ id, text: trimmed, done: done === true });
	}
	return subtasks;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** An ISO timestamp as the app writes them (Date#toISOString), or null. */
function readStamp(value: unknown): string | null {
	return typeof value === 'string' && value.length <= 30 && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;
}

export function isPriority(value: unknown): value is Priority {
	return PRIORITIES.includes(value as Priority);
}

/** A saved todo, or null if it is malformed. Fields added after a todo was saved get their defaults. */
export function toTodo(value: unknown): Todo | null {
	if (typeof value !== 'object' || value === null) return null;
	const todo = value as Record<string, unknown>;
	if (typeof todo.id !== 'string' || typeof todo.text !== 'string') return null;
	if (todo.status !== ACTIVE && todo.status !== COMPLETED) return null;
	const due = typeof todo.due === 'string' && DATE.test(todo.due) ? todo.due : null;
	return {
		id: todo.id,
		text: todo.text,
		status: todo.status,
		priority: isPriority(todo.priority) ? todo.priority : 'none',
		due,
		time: due !== null && typeof todo.time === 'string' && TIME.test(todo.time) ? todo.time : null,
		start: typeof todo.start === 'string' && DATE.test(todo.start) ? todo.start : null,
		completedAt: todo.status === COMPLETED ? readStamp(todo.completedAt) : null,
		history: Array.isArray(todo.history) ? todo.history.map(readStamp).filter((at): at is string => at !== null).sort().slice(-MAX_HISTORY) : [],
		deletedAt: readStamp(todo.deletedAt),
		notes: typeof todo.notes === 'string' ? todo.notes.slice(0, MAX_NOTES_LENGTH) : '',
		tags: Array.isArray(todo.tags) ? cleanTags(todo.tags.filter((tag): tag is string => typeof tag === 'string')) : [],
		...readRepeat(todo),
		subtasks: Array.isArray(todo.subtasks) ? cleanSubtasks(todo.subtasks) : [],
		// Never restore a todo stuck in edit mode.
		isEditable: false,
	};
}

/** Valid todos from a parsed array, dropping malformed entries and repeated ids. */
export function toTodos(values: unknown[]): Todo[] {
	const seen = new Set<string>();
	const todos: Todo[] = [];
	for (const todo of values.map(toTodo)) {
		if (todo && !seen.has(todo.id)) {
			seen.add(todo.id);
			todos.push(todo);
		}
	}
	return todos;
}

export function parseTodos(raw: string | null): Todo[] {
	try {
		const parsed: unknown = JSON.parse(raw ?? '[]');
		return Array.isArray(parsed) ? toTodos(parsed) : [];
	} catch {
		return [];
	}
}

/**
 * A todo as saved: edit mode is per-tab UI state, so it is left out, and so are fields at their
 * defaults, so lists that do not use a feature save exactly as they did before it existed.
 */
export function toSaved({ id, text, status, priority, due, time, start, notes, tags, repeat, every, weekdaysOnly, afterDone, subtasks, completedAt, history, deletedAt }: Todo): Record<string, unknown> {
	return {
		id,
		text,
		status,
		...(priority === 'none' ? {} : { priority }),
		...(due === null ? {} : { due }),
		...(time === null ? {} : { time }),
		...(start === null ? {} : { start }),
		...(completedAt === null ? {} : { completedAt }),
		...(history.length === 0 ? {} : { history }),
		...(deletedAt === null ? {} : { deletedAt }),
		...(notes === '' ? {} : { notes }),
		...(tags.length === 0 ? {} : { tags }),
		...savedRepeat({ repeat, every, weekdaysOnly, afterDone }),
		...(subtasks.length === 0 ? {} : { subtasks: subtasks.map(({ id: stepId, text: stepText, done }) => ({ id: stepId, text: stepText, done })) }),
	};
}

/** The saved list, or null if nothing is saved or storage is unavailable. */
export function readSavedTodos(key = STORAGE_KEY): Todo[] | null {
	try {
		const raw = localStorage.getItem(key);
		return raw === null ? null : parseTodos(raw);
	} catch {
		return null;
	}
}

export function loadTodos(key = STORAGE_KEY): Todo[] {
	try {
		return parseTodos(localStorage.getItem(key));
	} catch {
		return []; // Storage unavailable (e.g. blocked by browser settings).
	}
}

export function saveTodos(todos: Todo[], key = STORAGE_KEY): void {
	try {
		// Leaving out edit mode also means a tab that re-saves data it just received from another
		// tab writes the identical string, which fires no further storage event and so cannot
		// start a ping-pong between tabs.
		localStorage.setItem(key, JSON.stringify(todos.map(toSaved)));
	} catch {
		// Storage full or unavailable (e.g. private mode): keep working in memory.
	}
}
