export const STORAGE_KEY = 'todo-list.todos';

export const ACTIVE = 'Active';
export const COMPLETED = 'Completed';

export type TodoStatus = typeof ACTIVE | typeof COMPLETED;

export interface Todo {
	id: string;
	text: string;
	status: TodoStatus;
	isEditable: boolean;
}

export type TodoAction =
	| { type: 'add'; text: string }
	| { type: 'remove'; id: string }
	| { type: 'toggle'; id: string }
	| { type: 'setEditable'; id: string; isEditable: boolean }
	| { type: 'save'; id: string; text: string }
	| { type: 'clearCompleted' }
	| { type: 'sync'; todos: Todo[] };

export const FILTERS = ['All', 'Active', 'Completed'] as const;

export type Filter = (typeof FILTERS)[number];

export function filterTodos(todos: Todo[], filter: Filter): Todo[] {
	return filter === 'All' ? todos : todos.filter((todo) => todo.status === filter);
}

export function todosReducer(todos: Todo[], action: TodoAction): Todo[] {
	switch (action.type) {
		case 'add':
			return [...todos, { id: crypto.randomUUID(), text: action.text, status: ACTIVE, isEditable: false }];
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
				todo.id === action.id ? { ...todo, text: action.text, isEditable: false } : todo,
			);
		case 'sync': {
			// Another tab saved newer data: take it, but keep a todo this tab is editing in edit mode.
			const editing = new Set(todos.filter((todo) => todo.isEditable).map((todo) => todo.id));
			return action.todos.map((todo) => (editing.has(todo.id) ? { ...todo, isEditable: true } : todo));
		}
		case 'clearCompleted':
			return todos.filter((todo) => todo.status !== COMPLETED);
	}
}

function isTodo(value: unknown): value is Todo {
	if (typeof value !== 'object' || value === null) return false;
	const todo = value as Record<string, unknown>;
	return (
		typeof todo.id === 'string' &&
		typeof todo.text === 'string' &&
		(todo.status === ACTIVE || todo.status === COMPLETED)
	);
}

export function parseTodos(raw: string | null): Todo[] {
	try {
		const parsed: unknown = JSON.parse(raw ?? '[]');
		if (!Array.isArray(parsed)) return [];
		// Drop malformed entries and never restore a todo stuck in edit mode.
		return parsed.filter(isTodo).map((todo) => ({ ...todo, isEditable: false }));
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
		const saved = todos.map(({ id, text, status }) => ({ id, text, status }));
		localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
	} catch {
		// Storage full or unavailable (e.g. private mode): keep working in memory.
	}
}
