import { describe, expect, it } from 'vitest';
import { mergeTodos } from './merge';
import { SyncConflictError, loadBase, loadOwner, saveBase, syncDevice, syncList, ownTarget } from './cloud';
import { ALICE, FakeServer, fakeBackend } from './fake-cloud';
import { ACTIVE, COMPLETED, EMPTY_FIELDS, STORAGE_KEY, readSavedTodos, saveTodos, todosReducer, type Todo } from './todos';
import { beforeEach } from 'vitest';

function todo(id: string, overrides: Partial<Todo> = {}): Todo {
	return { id, text: id, status: ACTIVE, isEditable: false, ...EMPTY_FIELDS, completedAt: null, history: [], deletedAt: null, ...overrides };
}

const ids = (todos: Todo[]) => todos.map((t) => t.id);
const texts = (todos: Todo[]) => todos.map((t) => t.text);

describe('mergeTodos', () => {
	const a = todo('a');
	const b = todo('b');
	const c = todo('c');

	it('returns their list when only they changed', () => {
		const theirs = [a, { ...b, text: 'B!' }, c];
		expect(mergeTodos([a, b, c], [a, b, c], theirs)).toEqual(theirs);
	});

	it('returns my list when only I changed', () => {
		const mine: Todo[] = [c, a, { ...b, status: COMPLETED }];
		expect(mergeTodos([a, b, c], mine, [a, b, c])).toEqual(mine);
	});

	it('keeps todos added on both sides, each after the todo it followed', () => {
		const mine = [a, todo('mine'), b];
		const theirs = [a, b, todo('theirs')];
		expect(ids(mergeTodos([a, b], mine, theirs))).toEqual(['a', 'mine', 'b', 'theirs']);
	});

	it('merges how often a todo repeats field by field', () => {
		const base = todo('r', { repeat: 'weekly' });
		const mine = { ...base, every: 2 };
		const theirs = { ...base, afterDone: true };
		expect(mergeTodos([base], [mine], [theirs])[0]).toMatchObject({ repeat: 'weekly', every: 2, afterDone: true });
	});

	it('puts a todo added first on the other side first', () => {
		expect(ids(mergeTodos([a], [todo('new'), a], [a]))).toEqual(['new', 'a']);
	});

	it('deletes a todo deleted on one side and untouched on the other', () => {
		expect(ids(mergeTodos([a, b, c], [a, c], [a, b, c]))).toEqual(['a', 'c']);
		expect(ids(mergeTodos([a, b, c], [a, b, c], [a, c]))).toEqual(['a', 'c']);
	});

	it('keeps a todo deleted on one side but edited on the other, with the edit', () => {
		expect(mergeTodos([a, b], [a], [a, { ...b, text: 'edited' }])).toEqual([a, { ...b, text: 'edited' }]);
		expect(mergeTodos([a, b], [a, { ...b, notes: 'more' }], [a])).toEqual([a, { ...b, notes: 'more' }]);
	});

	it('merges edits to different fields of the same todo', () => {
		const merged = mergeTodos([a], [{ ...a, text: 'Renamed' }], [{ ...a, status: COMPLETED, tags: ['work'] }]);
		expect(merged).toEqual([{ ...a, text: 'Renamed', status: COMPLETED, tags: ['work'] }]);
	});

	it('lets my edit win when both sides changed the same field', () => {
		expect(texts(mergeTodos([a], [{ ...a, text: 'mine' }], [{ ...a, text: 'theirs' }]))).toEqual(['mine']);
	});

	it('drops a time set on one side when the other side cleared the date', () => {
		const base = todo('t', { due: '2026-12-15' });
		const [merged] = mergeTodos([base], [{ ...base, time: '09:00' }], [{ ...base, due: null }]);
		expect(merged).toMatchObject({ due: null, time: null });
	});

	it('treats tags with the same values as unchanged', () => {
		const tagged = { ...a, tags: ['x', 'y'] };
		const merged = mergeTodos([tagged], [{ ...tagged, tags: ['x', 'y'] }], [{ ...tagged, tags: ['z'] }]);
		expect(merged[0]?.tags).toEqual(['z']);
	});

	it('keeps my order when I reordered, adding their new todos after their neighbour', () => {
		const merged = mergeTodos([a, b, c], [c, b, a], [a, todo('new'), b, c]);
		expect(ids(merged)).toEqual(['c', 'b', 'a', 'new']);
	});

	it('takes their order when I did not reorder', () => {
		expect(ids(mergeTodos([a, b, c], [a, b, c, todo('new')], [c, a, b]))).toEqual(['c', 'a', 'b', 'new']);
	});

	it('never duplicates a todo both sides have, even with no common base', () => {
		expect(ids(mergeTodos([], [a, b], [b, c]))).toEqual(['a', 'b', 'c']);
	});

	it('takes their version of a todo both sides have when there is no base (a first sync)', () => {
		// E.g. an old backup restored on a new phone, then signing in: the account is newer.
		const merged = mergeTodos([], [{ ...a, text: 'old', isEditable: true }], [{ ...a, text: 'new' }]);
		expect(merged).toEqual([{ ...a, text: 'new', isEditable: true }]);
	});

	it('keeps the todo I am editing in edit mode', () => {
		const merged = mergeTodos([a], [{ ...a, isEditable: true }], [{ ...a, text: 'renamed' }]);
		expect(merged).toEqual([{ ...a, text: 'renamed', isEditable: true }]);
	});

	it('never shows their todos in edit mode', () => {
		expect(mergeTodos([], [], [{ ...a, isEditable: true }])).toEqual([a]);
	});
});

describe('the merge action', () => {
	it('keeps changes made while the sync request was out', () => {
		const a = todo('a');
		const sent = [a];
		const now = [a, todo('added meanwhile')];
		const fromServer = [{ ...a, text: 'renamed elsewhere' }];
		const result = todosReducer(now, { type: 'merge', base: sent, todos: fromServer });
		expect(texts(result)).toEqual(['renamed elsewhere', 'added meanwhile']);
	});
});

describe('syncList', () => {
	it('creates the list on the server the first time', async () => {
		const server = new FakeServer();
		const backend = fakeBackend(server);
		const result = await syncList(ownTarget(backend, ALICE.id), [todo('a')], []);
		expect(backend.save).toHaveBeenCalledWith(0, [todo('a')]);
		expect(result).toEqual({ revision: 1, todos: [todo('a')] });
		expect(server.texts()).toEqual(['a']);
	});

	it('does not save when nothing changed', async () => {
		const server = new FakeServer();
		server.put([todo('a')]);
		const backend = fakeBackend(server);
		await syncList(ownTarget(backend, ALICE.id), [todo('a')], [todo('a')]);
		expect(backend.save).not.toHaveBeenCalled();
	});

	it('merges and retries when another device saves first', async () => {
		const server = new FakeServer();
		server.put([todo('a'), todo('b')]);
		const backend = fakeBackend(server);
		server.beforeNextSave = () => { server.put([todo('a'), todo('b'), todo('from phone')]); };
		const result = await syncList(ownTarget(backend, ALICE.id), [todo('a', { status: COMPLETED }), todo('b')], [todo('a'), todo('b')]);
		expect(backend.save).toHaveBeenCalledTimes(2);
		expect(texts(result.todos)).toEqual(['a', 'b', 'from phone']);
		expect(result.todos[0]?.status).toBe(COMPLETED);
		expect(server.todos).toEqual(result.todos);
		expect(result.revision).toBe(3);
	});

	it('gives up after repeated conflicts', async () => {
		const server = new FakeServer();
		const backend = fakeBackend(server);
		backend.save.mockResolvedValue(null);
		await expect(syncList(ownTarget(backend, ALICE.id), [todo('a')], [])).rejects.toBeInstanceOf(SyncConflictError);
		expect(backend.save).toHaveBeenCalledTimes(5);
	});
});

describe('syncDevice', () => {
	const L = [todo('a'), todo('y')];
	const fromPhone = [todo('a'), todo('y', { text: 'y edited on phone' }), todo('x')];

	beforeEach(() => {
		localStorage.clear();
	});

	function device(list: Todo[], base: Todo[], owner: string | null = ALICE.id) {
		saveTodos(list);
		saveBase(ALICE.id, base);
		if (owner) localStorage.setItem('todo-list.sync.owner', owner);
	}

	it('writes the saved list, the base and the owner together', async () => {
		const server = new FakeServer();
		server.put(fromPhone);
		device(L, L);
		const result = await syncDevice(fakeBackend(server), ALICE.id, L);
		expect(texts(readSavedTodos() ?? [])).toEqual(['a', 'y edited on phone', 'x']);
		expect(loadBase(ALICE.id)).toEqual(fromPhone);
		expect(loadOwner()).toBe(ALICE.id);
		expect(result?.replacedOtherAccount).toBe(false);
	});

	it('does not let a tab holding an older list undo what another tab just synced', async () => {
		// Two tabs hear about the phone's change at once. Tab A syncs first; tab B still shows the
		// old list in memory when its turn comes.
		const server = new FakeServer();
		server.put(fromPhone);
		device(L, L);
		const backend = fakeBackend(server);
		await syncDevice(backend, ALICE.id, L); // tab A
		await syncDevice(backend, ALICE.id, L); // tab B, with the stale list in memory
		expect(server.texts()).toEqual(['a', 'y edited on phone', 'x']);
		expect(backend.save).not.toHaveBeenCalled();
	});

	it('keeps changes saved by another tab while the request was out', async () => {
		const server = new FakeServer();
		server.put(L);
		device([...L, todo('mine')], L);
		const backend = fakeBackend(server);
		server.beforeNextSave = () => { saveTodos([...L, todo('mine'), todo('other tab')]); };
		const result = await syncDevice(backend, ALICE.id, []);
		expect(texts(result?.list ?? [])).toEqual(['a', 'y', 'mine', 'other tab']);
		expect(texts(readSavedTodos() ?? [])).toEqual(['a', 'y', 'mine', 'other tab']);
		// The server has what was sent; the other tab's todo goes with the next sync.
		expect(server.texts()).toEqual(['a', 'y', 'mine']);
		expect(loadBase(ALICE.id)).toEqual(server.todos);
	});

	it('replaces, never uploads, a list another account left on the device', async () => {
		const server = new FakeServer();
		server.put([todo('alice', { text: "Alice's" })]);
		device([todo('bob', { text: "Bob's" })], [], 'someone-else');
		const result = await syncDevice(fakeBackend(server), ALICE.id, []);
		expect(server.texts()).toEqual(["Alice's"]);
		expect(texts(readSavedTodos() ?? [])).toEqual(["Alice's"]);
		expect(result?.replacedOtherAccount).toBe(true);
		expect(loadOwner()).toBe(ALICE.id);
	});

	it('does nothing once the user is signed out, e.g. by another tab while this one waited', async () => {
		const server = new FakeServer();
		server.put(fromPhone);
		device([], []);
		const backend = fakeBackend(server, null);
		expect(await syncDevice(backend, ALICE.id, [])).toBeNull();
		expect(localStorage.getItem(STORAGE_KEY)).toBe('[]');
		expect(backend.load).not.toHaveBeenCalled();
	});
});
