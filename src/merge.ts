import { MAX_HISTORY, type Subtask, type Todo } from './todos';

/** Fields merged one by one, so edits to different fields of one todo on two devices both survive. */
const FIELDS = [
	'text', 'status', 'priority', 'due', 'time', 'start', 'notes', 'tags', 'repeat', 'every', 'weekdaysOnly', 'afterDone', 'subtasks',
	'completedAt', 'history', 'deletedAt',
] as const satisfies readonly (keyof Todo)[];
const SUBTASK_FIELDS = ['text', 'done'] as const satisfies readonly (keyof Subtask)[];

type Field = (typeof FIELDS)[number];

function sameSubtask(a: Subtask, b: Subtask): boolean {
	return a.id === b.id && a.text === b.text && a.done === b.done;
}

function sameValue(a: Todo[Field], b: Todo[Field]): boolean {
	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((item: string | Subtask, i) => {
			const other: string | Subtask | undefined = b[i];
			return typeof item === 'string' || typeof other === 'string' || other === undefined ? item === other : sameSubtask(item, other);
		});
	}
	return a === b;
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
		if (field !== 'subtasks' && field !== 'history' && !sameValue(mine[field], base[field])) Object.assign(merged, { [field]: mine[field] });
	}
	// When a repeating todo was done: completions recorded on either side are all kept, and one
	// taken back (by Undo) on one side goes.
	const mineAdded = mine.history.filter((at) => !base.history.includes(at));
	const mineRemoved = new Set(base.history.filter((at) => !mine.history.includes(at)));
	merged.history = [...new Set([...theirs.history, ...mineAdded])].filter((at) => !mineRemoved.has(at)).sort().slice(-MAX_HISTORY);
	if (merged.status !== 'Completed') merged.completedAt = null;
	// Subtasks are a list of their own, merged item by item like the todos: ticking a step on one
	// device and adding a step on another both survive.
	merged.subtasks = mergeList(base.subtasks, mine.subtasks, theirs.subtasks, SUBTASK_LIST);
	// A time only means something with a date: one device clearing the date clears the time too.
	if (merged.due === null) merged.time = null;
	return merged;
}

function mergeSubtask(base: Subtask, mine: Subtask, theirs: Subtask): Subtask {
	const merged = { ...theirs };
	for (const field of SUBTASK_FIELDS) {
		if (mine[field] !== base[field]) Object.assign(merged, { [field]: mine[field] });
	}
	return merged;
}

/** How to compare and combine the items of one kind of list. */
interface ListKind<T extends { id: string }> {
	same: (a: T, b: T) => boolean;
	merge: (base: T, mine: T, theirs: T) => T;
	/** Their version, taken as it is; `mine` is this side's version, if it has one. */
	take: (theirs: T, mine?: T) => T;
}

const TODO_LIST: ListKind<Todo> = {
	same: sameTodo,
	merge: mergeTodo,
	take: (theirs, mine) => ({ ...theirs, isEditable: mine?.isEditable ?? false }),
};

const SUBTASK_LIST: ListKind<Subtask> = {
	same: sameSubtask,
	merge: mergeSubtask,
	take: (theirs) => theirs,
};

/** True when the items both lists share are in a different order. */
function reordered(base: readonly { id: string }[], side: readonly { id: string }[]): boolean {
	const inSide = new Set(side.map((item) => item.id));
	const inBase = new Set(base.map((item) => item.id));
	const a = base.filter((item) => inSide.has(item.id));
	const b = side.filter((item) => inBase.has(item.id));
	return a.some((item, i) => item.id !== b[i]?.id);
}

/** The three-way merge behind mergeTodos, for any list of items with ids. */
function mergeList<T extends { id: string }>(base: readonly T[], mine: readonly T[], theirs: readonly T[], kind: ListKind<T>): T[] {
	const baseById = new Map(base.map((item) => [item.id, item]));
	const mineById = new Map(mine.map((item) => [item.id, item]));
	const theirsById = new Map(theirs.map((item) => [item.id, item]));

	const merged = new Map<string, T>();
	for (const id of new Set([...mineById.keys(), ...theirsById.keys()])) {
		const was = baseById.get(id);
		const m = mineById.get(id);
		const t = theirsById.get(id);
		if (m && t) {
			// On both sides with no common version, e.g. on a device's first sync, which may hold an
			// old backup: take theirs, which is the more likely to be current.
			merged.set(id, was ? kind.merge(was, m, t) : kind.take(t, m));
		} else if (m) {
			// Missing on their side: new here, or deleted there. Keep it only if it is new, or was
			// edited here since.
			if (!was || !kind.same(m, was)) merged.set(id, m);
		} else if (t) {
			if (!was || !kind.same(t, was)) merged.set(id, kind.take(t));
		}
	}

	const [primary, secondary] = reordered(base, mine) ? [mine, theirs] : [theirs, mine];
	const order = primary.map((item) => item.id).filter((id) => merged.has(id));
	const placed = new Set(order);
	// Items the other side added after everything both sides have go at the end, as new items
	// usually are; the rest go after the item they follow there.
	let lastShared = -1;
	secondary.forEach((item, i) => { if (placed.has(item.id)) lastShared = i; });
	let after: string | null = null;
	secondary.forEach(({ id }, i) => {
		if (merged.has(id) && !placed.has(id)) {
			const at: number = i > lastShared ? order.length : after === null ? 0 : order.indexOf(after) + 1;
			order.splice(at, 0, id);
			placed.add(id);
		}
		if (placed.has(id)) after = id;
	});
	return order.map((id) => merged.get(id)).filter((item): item is T => item !== undefined);
}

/**
 * Three-way merge of a todo list. `base` is the list both sides last agreed on, `mine` this
 * device's list and `theirs` the other side's (the server's, or the one just fetched).
 *
 * - A todo added on either side is kept.
 * - A todo deleted on one side is deleted, unless the other side edited it since: an edit
 *   wins over a delete, so no one loses work they did not mean to throw away.
 * - A todo edited on both sides is merged field by field; if both changed the same field,
 *   `mine` wins. With no base version of it (a first sync), `theirs` wins. Its subtasks are
 *   merged the same way, step by step.
 * - The order is `mine`'s if this side reordered, otherwise `theirs`', with todos only the
 *   other side has placed after the todo they follow there.
 */
export function mergeTodos(base: readonly Todo[], mine: readonly Todo[], theirs: readonly Todo[]): Todo[] {
	return mergeList(base, mine, theirs, TODO_LIST);
}
