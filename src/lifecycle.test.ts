import { describe, expect, it } from 'vitest';
import {
	EMPTY_FIELDS,
	NEW_STATE,
	TRASH_DAYS,
	deletedTodos,
	doneLately,
	dueNow,
	filterTodos,
	groupByDone,
	parseTodos,
	toSaved,
	todosReducer,
	type Todo,
} from './todos';
import { mergeTodos } from './merge';
import { advance, daysBetween } from '../supabase/functions/_shared/repeat';
import { parseQuickAdd } from './quick-add';

const todo = (overrides: Partial<Todo> & { id: string }): Todo => ({ text: overrides.id, ...EMPTY_FIELDS, ...NEW_STATE, history: [], ...overrides });
const AT = '2026-12-17T10:00:00.000Z';
const ids = (list: Todo[]) => list.map((item) => item.id);

describe('deleting', () => {
	it('moves todos to Recently deleted, where they can be restored in place or deleted for good', () => {
		const list = [todo({ id: 'a' }), todo({ id: 'b' }), todo({ id: 'c', status: 'Completed', completedAt: AT })];
		const deleted = todosReducer(list, { type: 'remove', id: 'b', at: AT });
		expect(ids(deleted)).toEqual(['a', 'b', 'c']);
		expect(deleted[1]?.deletedAt).toBe(AT);
		expect(ids(filterTodos(deleted, 'All'))).toEqual(['a', 'c']);
		expect(ids(deletedTodos(deleted))).toEqual(['b']);

		const cleared = todosReducer(deleted, { type: 'clearCompleted', at: '2026-12-17T11:00:00.000Z' });
		// Most recently deleted first.
		expect(ids(deletedTodos(cleared))).toEqual(['c', 'b']);

		const restored = todosReducer(cleared, { type: 'undelete', ids: ['b'] });
		expect(ids(filterTodos(restored, 'All'))).toEqual(['a', 'b']);

		const purged = todosReducer(restored, { type: 'purge', ids: ['c', 'a'] });
		// Only what is in Recently deleted can be deleted for good.
		expect(ids(purged)).toEqual(['a', 'b']);
	});

	it('deletes for good what has been in Recently deleted for 30 days', () => {
		const old = new Date(Date.parse(AT) - TRASH_DAYS * 86_400_000).toISOString();
		const almost = new Date(Date.parse(AT) - (TRASH_DAYS * 86_400_000 - 60_000)).toISOString();
		const list = [todo({ id: 'old', deletedAt: old }), todo({ id: 'almost', deletedAt: almost }), todo({ id: 'live' })];
		expect(ids(todosReducer(list, { type: 'purgeExpired', now: AT }))).toEqual(['almost', 'live']);
		// Nothing to purge: the same list, so nothing re-renders or re-saves.
		const kept = [todo({ id: 'live' })];
		expect(todosReducer(kept, { type: 'purgeExpired', now: AT })).toBe(kept);
	});

	it('leaves deleted todos out of tags, Today and the badge count', () => {
		const list = [todo({ id: 'a', due: '2026-12-17', tags: ['x'], deletedAt: AT }), todo({ id: 'b', due: '2026-12-17' })];
		expect(ids(dueNow(list, '2026-12-17'))).toEqual(['b']);
		expect(filterTodos(list, 'All', '#x')).toEqual([]);
	});

	it('saves and reads back when it was deleted, done and started', () => {
		const original = todo({ id: 'a', status: 'Completed', completedAt: AT, deletedAt: AT, start: '2026-12-20', history: ['2026-12-01T09:00:00.000Z'] });
		const [read] = parseTodos(JSON.stringify([toSaved(original)]));
		expect(read).toEqual(original);
		// Garbage is dropped, not trusted.
		const [junk] = parseTodos(JSON.stringify([{ id: 'j', text: 'j', status: 'Active', completedAt: AT, deletedAt: 'yesterday', start: 'soon', history: ['x', AT, 3] }]));
		expect(junk).toMatchObject({ completedAt: null, deletedAt: null, start: null, history: [AT] });
	});

	it('merges a delete on one device with an edit on the other: deleted, with the edit', () => {
		const base = [todo({ id: 'a' })];
		const mine = [todo({ id: 'a', deletedAt: AT })];
		const theirs = [todo({ id: 'a', text: 'edited' })];
		expect(mergeTodos(base, mine, theirs)[0]).toMatchObject({ text: 'edited', deletedAt: AT });
	});
});

describe('checking off and skipping', () => {
	it('records when a todo was done, and forgets it when it is unchecked', () => {
		const [done] = todosReducer([todo({ id: 'a' })], { type: 'toggle', id: 'a', today: '2026-12-17', at: AT });
		expect(done).toMatchObject({ status: 'Completed', completedAt: AT });
		const [undone] = todosReducer(done ? [done] : [], { type: 'toggle', id: 'a', today: '2026-12-17' });
		expect(undone).toMatchObject({ status: 'Active', completedAt: null });
	});

	it('remembers each time a repeating todo was done, but not a skip', () => {
		const weekly = todo({ id: 'w', repeat: 'weekly', due: '2026-12-17', subtasks: [{ id: 's', text: 's', done: true }] });
		const [done] = todosReducer([weekly], { type: 'toggle', id: 'w', today: '2026-12-17', at: AT });
		expect(done).toMatchObject({ status: 'Active', due: '2026-12-24', history: [AT], subtasks: [{ done: false }] });
		const [skipped] = todosReducer(done ? [done] : [], { type: 'skipMany', ids: ['w'], today: '2026-12-17' });
		expect(skipped).toMatchObject({ status: 'Active', due: '2026-12-31', history: [AT] });
		// Only repeating todos to do can be skipped.
		const plain = [todo({ id: 'p', due: '2026-12-17' })];
		expect(todosReducer(plain, { type: 'skipMany', ids: ['p'], today: '2026-12-17' })).toEqual(plain);
	});

	it('moves the start date along with the due date', () => {
		expect(daysBetween('2026-12-17', '2027-01-14')).toBe(28);
		expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2); // across a clock change
		const rule = { repeat: 'monthly', every: 1, weekdaysOnly: false, afterDone: false } as const;
		expect(advance({ ...rule, due: '2026-12-20', start: '2026-12-13' }, '2026-12-20')).toEqual({ due: '2027-01-20', start: '2027-01-13' });
		expect(advance({ ...rule, due: null, start: '2026-12-13' }, '2026-12-20')).toEqual({ due: '2027-01-20', start: null });
	});

	it('merges completions made on two devices, and one taken back by Undo', () => {
		const one = '2026-12-10T09:00:00.000Z';
		const two = '2026-12-17T09:00:00.000Z';
		const three = '2026-12-17T10:00:00.000Z';
		const base = [todo({ id: 'w', repeat: 'daily', history: [one] })];
		const mine = [todo({ id: 'w', repeat: 'daily', history: [one, two] })];
		const theirs = [todo({ id: 'w', repeat: 'daily', history: [one, three] })];
		expect(mergeTodos(base, mine, theirs)[0]?.history).toEqual([one, two, three]);
		const undone = [todo({ id: 'w', repeat: 'daily', history: [] })];
		expect(mergeTodos(base, undone, theirs)[0]?.history).toEqual([three]);
	});
});

describe('start dates', () => {
	it('keep a todo out of Today, Upcoming and Active until it starts, but in All', () => {
		const list = [todo({ id: 'later', due: '2026-12-17', start: '2026-12-18' }), todo({ id: 'now', due: '2026-12-17', start: '2026-12-17' })];
		expect(ids(filterTodos(list, 'Today', '', null, '2026-12-17'))).toEqual(['now']);
		expect(ids(filterTodos(list, 'Upcoming', '', null, '2026-12-17'))).toEqual(['now']);
		expect(ids(filterTodos(list, 'Active', '', null, '2026-12-17'))).toEqual(['now']);
		expect(ids(filterTodos(list, 'All', '', null, '2026-12-17'))).toEqual(['later', 'now']);
		expect(ids(filterTodos(list, 'Today', '', null, '2026-12-18'))).toEqual(['later', 'now']);
	});

	it('are read from quick add', () => {
		expect(parseQuickAdd('Renew passport start dec 20', '2026-12-17')).toMatchObject({ text: 'Renew passport', start: '2026-12-20', found: { start: 'start dec 20' } });
		expect(parseQuickAdd('Taxes starts on 2027-02-01 due 2027-04-15', '2026-12-17')).toMatchObject({ text: 'Taxes', start: '2027-02-01', due: '2027-04-15' });
		// "start" not followed by a date is just a word; the date is the due date.
		expect(parseQuickAdd('Start running tomorrow', '2026-12-17')).toMatchObject({ text: 'Start running', due: '2026-12-18' });
		expect(parseQuickAdd('Start running tomorrow', '2026-12-17').start).toBeUndefined();
		expect(parseQuickAdd('Plan trip start fri', '2026-12-17', ['start'])).toMatchObject({ text: 'Plan trip start', due: '2026-12-18' });
	});
});

describe('the Completed view', () => {
	it('groups by the day each was done, latest first, with undated ones last', () => {
		const at = (iso: string) => new Date(iso).toISOString();
		const list = [
			todo({ id: 'old', status: 'Completed' }),
			todo({ id: 'mon', status: 'Completed', completedAt: at('2026-12-14T09:00:00') }),
			todo({ id: 'wed1', status: 'Completed', completedAt: at('2026-12-16T09:00:00') }),
			todo({ id: 'wed2', status: 'Completed', completedAt: at('2026-12-16T18:00:00') }),
		];
		expect(groupByDone(list).map((group) => [group.date, ids(group.todos)])).toEqual([
			['2026-12-16', ['wed2', 'wed1']],
			['2026-12-14', ['mon']],
			[null, ['old']],
		]);
	});

	it('counts what was done lately, repeats included, deleted ones not', () => {
		const at = (iso: string) => new Date(iso).toISOString();
		const list = [
			todo({ id: 'a', status: 'Completed', completedAt: at('2026-12-16T09:00:00') }),
			todo({ id: 'b', status: 'Completed', completedAt: at('2026-12-01T09:00:00') }),
			todo({ id: 'r', repeat: 'daily', history: [at('2026-12-15T09:00:00'), at('2026-12-17T08:00:00'), at('2026-11-01T08:00:00')] }),
			todo({ id: 'gone', status: 'Completed', completedAt: at('2026-12-16T09:00:00'), deletedAt: AT }),
		];
		expect(doneLately(list, '2026-12-17', 7)).toBe(3);
	});
});
