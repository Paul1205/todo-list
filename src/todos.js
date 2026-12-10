export const STORAGE_KEY = 'todo-list.todos';

export const ACTIVE = 'Active';
export const COMPLETED = 'Completed';

export function todosReducer(todos, action) {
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
		default:
			throw new Error(`Unknown action: ${action.type}`);
	}
}

export function loadTodos() {
	try {
		const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
		if (!Array.isArray(parsed)) return [];
		// Never restore a todo stuck in edit mode.
		return parsed.map((todo) => ({ ...todo, isEditable: false }));
	} catch {
		return [];
	}
}

export function saveTodos(todos) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
	} catch {
		// Storage full or unavailable (e.g. private mode): keep working in memory.
	}
}
