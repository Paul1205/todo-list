import { describe, expect, it } from 'vitest';
import { clockIn, instantOf, planReminders, readReminderTodos, type ReminderTodo } from '../supabase/functions/_shared/reminders';

const todo = (id: string, fields: Partial<ReminderTodo> = {}): ReminderTodo => ({ id, text: id, status: 'Active', due: null, time: null, ...fields });
const LONDON = 'Europe/London';
const NEW_YORK = 'America/New_York';

describe('time zones', () => {
	it('leaves out todos in Recently deleted', () => {
		const saved = [{ id: 'a', text: 'a', status: 'Active' }, { id: 'b', text: 'b', status: 'Active', deletedAt: '2026-12-15T07:00:00.000Z' }];
		expect(readReminderTodos(saved).map((item) => item.id)).toEqual(['a']);
	});

	it('reads the clock in a time zone', () => {
		expect(clockIn(new Date('2026-12-15T23:30:00Z'), 'Asia/Tokyo')).toEqual({ date: '2026-12-16', time: '08:30' });
		expect(clockIn(new Date('2026-12-15T00:05:00Z'), 'America/Los_Angeles')).toEqual({ date: '2026-12-14', time: '16:05' });
	});

	it('finds the moment a wall-clock time happens, in winter and summer', () => {
		expect(new Date(instantOf('2026-12-15', '09:00', NEW_YORK)).toISOString()).toBe('2026-12-15T14:00:00.000Z');
		expect(new Date(instantOf('2026-07-15', '09:00', NEW_YORK)).toISOString()).toBe('2026-07-15T13:00:00.000Z');
		expect(new Date(instantOf('2026-07-15', '09:00', 'Asia/Kolkata')).toISOString()).toBe('2026-07-15T03:30:00.000Z');
	});

	it('handles the days the clocks change', () => {
		// 2026-03-29 01:30 does not exist in London (01:00 → 02:00); it comes out at 02:30 BST.
		expect(new Date(instantOf('2026-03-29', '01:30', LONDON)).toISOString()).toBe('2026-03-29T01:30:00.000Z');
		// 2026-10-25 01:30 happens twice in London; the first (BST) is used.
		expect(new Date(instantOf('2026-10-25', '01:30', LONDON)).toISOString()).toBe('2026-10-25T00:30:00.000Z');
		expect(new Date(instantOf('2026-10-25', '03:00', LONDON)).toISOString()).toBe('2026-10-25T03:00:00.000Z');
	});
});

describe('planReminders', () => {
	const base = { timeZone: NEW_YORK, sent: [] as string[], lastDigest: null };

	it('sends a timed reminder once, at its time, and not long after', () => {
		const todos = [todo('dentist', { due: '2026-12-15', time: '15:00' })];
		const before = planReminders({ ...base, todos, now: new Date('2026-12-15T19:59:00Z') });
		expect(before.messages).toEqual([]);
		const at = planReminders({ ...base, todos, now: new Date('2026-12-15T20:00:30Z') });
		// About one todo, so it says which: the Done and Snooze buttons act on it.
		expect(at.messages).toEqual([{ key: 'dentist@2026-12-15T15:00', tag: 'todo-dentist', title: 'dentist', body: 'Due now', target: { todoId: 'dentist', due: '2026-12-15', time: '15:00' } }]);
		expect(at.sent).toEqual(['dentist@2026-12-15T15:00']);
		const again = planReminders({ ...base, todos, sent: at.sent, now: new Date('2026-12-15T20:01:00Z') });
		expect(again.messages).toEqual([]);
		expect(again.sent).toEqual(at.sent);
		const stale = planReminders({ ...base, todos, now: new Date('2026-12-16T03:00:00Z') });
		expect(stale.messages).toEqual([]);
		// Long past, the key is forgotten.
		expect(planReminders({ ...base, todos, sent: at.sent, now: new Date('2026-12-16T12:00:00Z') }).sent).toEqual([]);
	});

	it('reminds again when the time or date changes, and never for completed todos', () => {
		const sent = ['dentist@2026-12-15T15:00'];
		const moved = [todo('dentist', { due: '2026-12-15', time: '15:30' })];
		expect(planReminders({ ...base, todos: moved, sent, now: new Date('2026-12-15T20:30:00Z') }).messages).toHaveLength(1);
		const done = [todo('dentist', { due: '2026-12-15', time: '15:30', status: 'Completed' })];
		expect(planReminders({ ...base, todos: done, now: new Date('2026-12-15T20:30:00Z') }).messages).toEqual([]);
	});

	it('groups many todos due at once into one notification', () => {
		const todos = ['a', 'b', 'c', 'd', 'e'].map((id) => todo(id, { due: '2026-12-15', time: '13:00' }));
		const plan = planReminders({ ...base, todos, now: new Date('2026-12-15T18:00:00Z') });
		expect(plan.messages).toEqual([expect.objectContaining({ title: '5 tasks due now', body: 'a, b, c and 2 more' })]);
		// Several at once: no single todo for buttons to act on.
		expect(plan.messages[0]?.target).toBeUndefined();
		expect(plan.sent).toHaveLength(5);
	});

	it('sends the morning summary once, from 9:00 local time, only when something is due', () => {
		const todos = [todo('late', { due: '2026-12-14' }), todo('today', { due: '2026-12-15' }), todo('later', { due: '2026-12-20' })];
		expect(planReminders({ ...base, todos, now: new Date('2026-12-15T13:59:00Z') })).toEqual({ messages: [], sent: [] });
		const morning = planReminders({ ...base, todos, now: new Date('2026-12-15T14:00:00Z') });
		expect(morning.digestDate).toBe('2026-12-15');
		expect(morning.messages).toEqual([
			{ key: 'digest:2026-12-15', tag: 'todo-list-due', title: '1 task due today, 1 task overdue', body: 'late, today' },
		]);
		expect(planReminders({ ...base, todos, lastDigest: '2026-12-15', now: new Date('2026-12-15T14:05:00Z') }).messages).toEqual([]);
		// Nothing due: no notification, but the day is still marked as done.
		const quiet = planReminders({ ...base, todos: todos.slice(2), now: new Date('2026-12-15T14:00:00Z') });
		expect(quiet).toEqual({ messages: [], digestDate: '2026-12-15', sent: [] });
		// Not in the afternoon, if the morning was missed.
		expect(planReminders({ ...base, todos, now: new Date('2026-12-15T18:00:00Z') }).messages).toEqual([]);
	});

	it('reads saved lists defensively', () => {
		expect(readReminderTodos([
			{ id: 'a', text: 'A', status: 'Active', due: '2026-12-15', time: '9:00' },
			{ id: 'b', text: 'B', status: 'Active', time: '09:00' },
			{ id: 3, text: 'C', status: 'Active' },
			null,
		])).toEqual([todo('a', { text: 'A', due: '2026-12-15' }), todo('b', { text: 'B' })]);
		expect(readReminderTodos({ not: 'a list' })).toEqual([]);
	});
});
