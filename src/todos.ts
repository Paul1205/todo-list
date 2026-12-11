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

/** What a todo is made of when it is added or edited. */
export interface TodoFields {
	text: string;
	priority: Priority;
	/** Local calendar date as YYYY-MM-DD, or null for no due date. */
	due: string | null;
}

export interface Todo extends TodoFields {
	id: string;
	status: TodoStatus;
	isEditable: boolean;
}

/** A removed todo and where it was, so it can be put back by Undo. */
export interface RemovedTodo {
	todo: Todo;
	index: number;
}

export type TodoAction =
	| ({ type: 'add' } & TodoFields)
	| { type: 'remove'; id: string }
	| { type: 'toggle'; id: string }
	| { type: 'setEditable'; id: string; isEditable: boolean }
	| ({ type: 'save'; id: string } & TodoFields)
	| { type: 'move'; id: string; targetId: string }
	| { type: 'restore'; removed: RemovedTodo[] }
	| { type: 'clearCompleted' }
	| { type: 'sync'; todos: Todo[] };

export const FILTERS = ['All', 'Active', 'Completed'] as const;

export type Filter = (typeof FILTERS)[number];

export function filterTodos(todos: Todo[], filter: Filter, query = ''): Todo[] {
	const needle = query.trim().toLocaleLowerCase();
	return todos.filter(
		(todo) =>
			(filter === 'All' || todo.status === filter) &&
			(!needle || todo.text.toLocaleLowerCase().includes(needle)),
	);
}

/** The todos the given action would remove, with their positions, for Undo. */
export function removedBy(todos: Todo[], action: { type: 'remove'; id: string } | { type: 'clearCompleted' }): RemovedTodo[] {
	const removed: RemovedTodo[] = [];
	todos.forEach((todo, index) => {
		if (action.type === 'remove' ? todo.id === action.id : todo.status === COMPLETED) {
			removed.push({ todo: { ...todo, isEditable: false }, index });
		}
	});
	return removed;
}

export function todosReducer(todos: Todo[], action: TodoAction): Todo[] {
	switch (action.type) {
		case 'add':
			return [
				...todos,
				{ id: crypto.randomUUID(), text: action.text, priority: action.priority, due: action.due, status: ACTIVE, isEditable: false },
			];
		case 'remove':
			return todos.filter((todo) => todo.id !== action.id);
		case 'toggle':
			return todos.map((todo) =>
				todo.id === action.id
					? { ...todo, status: todo.status === ACTIVE ? COMPLETED : ACTIVE }
					: todo,
			);
		case 'setEditable':
			return todos.map((todo) =>
				todo.id === action.id ? { ...todo, isEditable: action.isEditable } : todo,
			);
		case 'save':
			return todos.map((todo) =>
				todo.id === action.id
					? { ...todo, text: action.text, priority: action.priority, due: action.due, isEditable: false }
					: todo,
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
		case 'sync': {
			// Another tab saved newer data: take it, but keep a todo this tab is editing in edit mode.
			const editing = new Set(todos.filter((todo) => todo.isEditable).map((todo) => todo.id));
			return action.todos.map((todo) => (editing.has(todo.id) ? { ...todo, isEditable: true } : todo));
		}
		case 'clearCompleted':
			return todos.filter((todo) => todo.status !== COMPLETED);
	}
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isPriority(value: unknown): value is Priority {
	return PRIORITIES.includes(value as Priority);
}

/** A saved todo, or null if it is malformed. Todos saved before priorities and due dates existed get the defaults. */
function toTodo(value: unknown): Todo | null {
	if (typeof value !== 'object' || value === null) return null;
	const todo = value as Record<string, unknown>;
	if (typeof todo.id !== 'string' || typeof todo.text !== 'string') return null;
	if (todo.status !== ACTIVE && todo.status !== COMPLETED) return null;
	return {
		id: todo.id,
		text: todo.text,
		status: todo.status,
		priority: isPriority(todo.priority) ? todo.priority : 'none',
		due: typeof todo.due === 'string' && DATE.test(todo.due) ? todo.due : null,
		// Never restore a todo stuck in edit mode.
		isEditable: false,
	};
}

export function parseTodos(raw: string | null): Todo[] {
	try {
		const parsed: unknown = JSON.parse(raw ?? '[]');
		if (!Array.isArray(parsed)) return [];
		// Drop malformed entries.
		return parsed.map(toTodo).filter((todo) => todo !== null);
	} catch {
		return [];
	}
}

export function loadTodos(): Todo[] {
	try {
		return parseTodos(localStorage.getItem(STORAGE_KEY));
	} catch {
		return []; // Storage unavailable (e.g. blocked by browser settings).
	}
}

export function saveTodos(todos: Todo[]): void {
	try {
		// Edit mode is per-tab UI state, so it is not saved. Leaving it out also means a tab that
		// re-saves data it just received from another tab writes the identical string, which
		// fires no further storage event and so cannot start a ping-pong between tabs.
		// Default priority and due date are left out, so lists without them save exactly as before.
		const saved = todos.map(({ id, text, status, priority, due }) => ({
			id,
			text,
			status,
			...(priority === 'none' ? {} : { priority }),
			...(due === null ? {} : { due }),
		}));
		localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
	} catch {
		// Storage full or unavailable (e.g. private mode): keep working in memory.
	}
}
