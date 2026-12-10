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
	| { type: 'clearCompleted' };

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

export function loadTodos(): Todo[] {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
		if (!Array.isArray(parsed)) return [];
		// Drop malformed entries and never restore a todo stuck in edit mode.
		return parsed.filter(isTodo).map((todo) => ({ ...todo, isEditable: false }));
	} catch {
		return [];
	}
}

export function saveTodos(todos: Todo[]): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
	} catch {
		// Storage full or unavailable (e.g. private mode): keep working in memory.
	}
}
