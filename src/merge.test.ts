import { describe, expect, it } from 'vitest';
import { mergeTodos } from './merge';
import { SyncConflictError, syncList } from './cloud';
import { ALICE, FakeServer, fakeBackend } from './fake-cloud';
import { ACTIVE, COMPLETED, EMPTY_FIELDS, todosReducer, type Todo } from './todos';

function todo(id: string, overrides: Partial<Todo> = {}): Todo {
	return { id, text: id, status: ACTIVE, isEditable: false, ...EMPTY_FIELDS, ...overrides };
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
		const result = await syncList(backend, ALICE.id, [todo('a')], []);
		expect(backend.save).toHaveBeenCalledWith(0, [todo('a')]);
		expect(result).toEqual({ revision: 1, todos: [todo('a')] });
		expect(server.texts()).toEqual(['a']);
	});

	it('does not save when nothing changed', async () => {
		const server = new FakeServer();
		server.put([todo('a')]);
		const backend = fakeBackend(server);
		await syncList(backend, ALICE.id, [todo('a')], [todo('a')]);
		expect(backend.save).not.toHaveBeenCalled();
	});

	it('merges and retries when another device saves first', async () => {
		const server = new FakeServer();
		server.put([todo('a'), todo('b')]);
		const backend = fakeBackend(server);
		server.beforeNextSave = () => { server.put([todo('a'), todo('b'), todo('from phone')]); };
		const result = await syncList(backend, ALICE.id, [todo('a', { status: COMPLETED }), todo('b')], [todo('a'), todo('b')]);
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
		await expect(syncList(backend, ALICE.id, [todo('a')], [])).rejects.toBeInstanceOf(SyncConflictError);
		expect(backend.save).toHaveBeenCalledTimes(5);
	});
});
