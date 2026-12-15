import type { Todo } from './todos';

/** Fields merged one by one, so edits to different fields of one todo on two devices both survive. */
const FIELDS = ['text', 'status', 'priority', 'due', 'notes', 'tags', 'repeat'] as const satisfies readonly (keyof Todo)[];

type Field = (typeof FIELDS)[number];

function sameValue(a: Todo[Field], b: Todo[Field]): boolean {
	return Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((tag, i) => tag === b[i]) : a === b;
}

/** Same content, ignoring edit mode (which is per-tab UI state). */
export function sameTodo(a: Todo, b: Todo): boolean {
	return a.id === b.id && FIELDS.every((field) => sameValue(a[field], b[field]));
}

/** Same todos, with the same content, in the same order. */
export function sameTodos(a: readonly Todo[], b: readonly Todo[]): boolean {
	return a.length === b.length && a.every((todo, i) => {
		const other = b[i];
		return other !== undefined && sameTodo(todo, other);
	});
}

/** Field by field: whichever side changed a field since the base wins; if both did, this side wins. */
function mergeTodo(base: Todo, mine: Todo, theirs: Todo): Todo {
	const merged: Todo = { ...theirs, isEditable: mine.isEditable };
	for (const field of FIELDS) {
		if (!sameValue(mine[field], base[field])) Object.assign(merged, { [field]: mine[field] });
	}
	return merged;
}

/** True when the todos both lists share are in a different order. */
function reordered(base: readonly Todo[], side: readonly Todo[]): boolean {
	const inSide = new Set(side.map((todo) => todo.id));
	const inBase = new Set(base.map((todo) => todo.id));
	const a = base.filter((todo) => inSide.has(todo.id));
	const b = side.filter((todo) => inBase.has(todo.id));
	return a.some((todo, i) => todo.id !== b[i]?.id);
}

/**
 * Three-way merge of a todo list. `base` is the list both sides last agreed on, `mine` this
 * device's list and `theirs` the other side's (the server's, or the one just fetched).
 *
 * - A todo added on either side is kept.
 * - A todo deleted on one side is deleted, unless the other side edited it since: an edit
 *   wins over a delete, so no one loses work they did not mean to throw away.
 * - A todo edited on both sides is merged field by field; if both changed the same field,
 *   `mine` wins. With no base version of it (a first sync), `theirs` wins.
 * - The order is `mine`'s if this side reordered, otherwise `theirs`', with todos only the
 *   other side has placed after the todo they follow there.
 */
export function mergeTodos(base: readonly Todo[], mine: readonly Todo[], theirs: readonly Todo[]): Todo[] {
	const baseById = new Map(base.map((todo) => [todo.id, todo]));
	const mineById = new Map(mine.map((todo) => [todo.id, todo]));
	const theirsById = new Map(theirs.map((todo) => [todo.id, todo]));

	const merged = new Map<string, Todo>();
	for (const id of new Set([...mineById.keys(), ...theirsById.keys()])) {
		const was = baseById.get(id);
		const m = mineById.get(id);
		const t = theirsById.get(id);
		if (m && t) {
			// On both sides with no common version, e.g. on a device's first sync, which may hold an
			// old backup: take theirs, which is the more likely to be current.
			merged.set(id, was ? mergeTodo(was, m, t) : { ...t, isEditable: m.isEditable });
		} else if (m) {
			// Missing on their side: new here, or deleted there. Keep it only if it is new, or was
			// edited here since.
			if (!was || !sameTodo(m, was)) merged.set(id, m);
		} else if (t) {
			if (!was || !sameTodo(t, was)) merged.set(id, { ...t, isEditable: false });
		}
	}

	const [primary, secondary] = reordered(base, mine) ? [mine, theirs] : [theirs, mine];
	const order = primary.map((todo) => todo.id).filter((id) => merged.has(id));
	const placed = new Set(order);
	// Todos the other side added after everything both sides have go at the end, as new todos
	// usually are; the rest go after the todo they follow there.
	let lastShared = -1;
	secondary.forEach((todo, i) => { if (placed.has(todo.id)) lastShared = i; });
	let after: string | null = null;
	secondary.forEach(({ id }, i) => {
		if (merged.has(id) && !placed.has(id)) {
			const at: number = i > lastShared ? order.length : after === null ? 0 : order.indexOf(after) + 1;
			order.splice(at, 0, id);
			placed.add(id);
		}
		if (placed.has(id)) after = id;
	});
	return order.map((id) => merged.get(id)).filter((todo): todo is Todo => todo !== undefined);
}
