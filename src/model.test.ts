import { describe, expect, it } from 'vitest';
import { addInterval, nextDue, type Interval } from './dates';
import {
	EMPTY_FIELDS,
	NO_REPEAT,
	type RepeatRule,
	allTags,
	extractHashtags,
	filterTodos,
	parseTagInput,
	parseTodos,
	sortTodos,
	toSaved,
	todosReducer,
	type Todo,
} from './todos';
import { BACKUP_FORMAT, makeBackup, readBackup } from './backup';
import { dueTodos, reminderMessage } from './reminders';

const todo = (overrides: Partial<Todo> & { id: string }): Todo => ({
	text: overrides.id,
	status: 'Active',
	isEditable: false,
	...EMPTY_FIELDS, completedAt: null, history: [], deletedAt: null,
	...overrides,
});

describe('addInterval', () => {
	it.each([
		['2026-12-14', 'daily', '2026-12-15'],
		['2026-12-31', 'daily', '2027-01-01'],
		['2026-12-28', 'weekly', '2027-01-04'],
		['2026-01-31', 'monthly', '2026-02-28'],
		['2028-01-31', 'monthly', '2028-02-29'],
		['2026-12-15', 'monthly', '2027-01-15'],
		['2028-02-29', 'yearly', '2029-02-28'],
		['2026-03-08', 'daily', '2026-03-09'], // US DST starts
	] as const)('%s + %s = %s', (from, interval, expected) => {
		expect(addInterval(from, interval)).toBe(expected);
	});
});

const rule = (repeat: Interval, more: Partial<RepeatRule> = {}): RepeatRule => ({ ...NO_REPEAT, repeat, ...more });

describe('nextDue', () => {
	it('moves a todo done on time, or early, to the following occurrence', () => {
		expect(nextDue('2026-12-14', rule('weekly'), '2026-12-14')).toBe('2026-12-21');
		expect(nextDue('2026-12-18', rule('weekly'), '2026-12-14')).toBe('2026-12-25');
	});

	it('keeps the schedule when done late, and never lands in the past', () => {
		// Due Monday the 7th, done Wednesday the 16th: next is Monday the 21st.
		expect(nextDue('2026-12-07', rule('weekly'), '2026-12-16')).toBe('2026-12-21');
		expect(nextDue('2026-11-01', rule('daily'), '2026-12-14')).toBe('2026-12-15');
	});

	it('counts from today when there is no due date', () => {
		expect(nextDue(null, rule('monthly'), '2026-12-14')).toBe('2027-01-14');
	});

	it('repeats every so many days, weeks, months or years', () => {
		expect(nextDue('2026-12-14', rule('weekly', { every: 2 }), '2026-12-14')).toBe('2026-12-28');
		expect(nextDue('2026-12-14', rule('daily', { every: 3 }), '2026-12-20')).toBe('2026-12-23');
		expect(nextDue('2026-01-31', rule('monthly', { every: 3 }), '2026-01-31')).toBe('2026-04-30');
		expect(nextDue('2024-02-29', rule('yearly', { every: 2 }), '2024-03-01')).toBe('2026-02-28');
	});

	it('keeps a monthly todo at the end of the month instead of drifting', () => {
		// Due Jan 31, done in March: Feb 28 is past, so Mar 31, not Mar 28.
		expect(nextDue('2026-01-31', rule('monthly'), '2026-03-01')).toBe('2026-03-31');
	});

	it('skips weekends for weekdays only', () => {
		// Friday the 18th → Monday the 21st.
		expect(nextDue('2026-12-18', rule('daily', { weekdaysOnly: true }), '2026-12-18')).toBe('2026-12-21');
		expect(nextDue('2026-12-14', rule('daily', { weekdaysOnly: true }), '2026-12-14')).toBe('2026-12-15');
		// Done on Saturday with nothing due: Monday.
		expect(nextDue(null, rule('daily', { weekdaysOnly: true }), '2026-12-19')).toBe('2026-12-21');
	});

	it('counts from the day it is done with after done', () => {
		// Due the 1st, done the 10th: 3 days after the 10th, not after the 1st.
		expect(nextDue('2026-12-01', rule('daily', { every: 3, afterDone: true }), '2026-12-10')).toBe('2026-12-13');
		// Done early counts from today too.
		expect(nextDue('2026-12-20', rule('weekly', { afterDone: true }), '2026-12-14')).toBe('2026-12-21');
	});
});

describe('tags', () => {
	it('pulls #tags out of new todo text', () => {
		expect(extractHashtags('Buy milk #errands #Home')).toEqual({ text: 'Buy milk', tags: ['errands', 'home'] });
		expect(extractHashtags('Call #mum about #sunday-lunch')).toEqual({ text: 'Call about', tags: ['mum', 'sunday-lunch'] });
	});

	it('leaves # that is not a tag alone, and never empties the text', () => {
		expect(extractHashtags('Fix bug #42 in C#')).toEqual({ text: 'Fix bug in C#', tags: ['42'] });
		expect(extractHashtags('Issue#5 stays')).toEqual({ text: 'Issue#5 stays', tags: [] });
		expect(extractHashtags('#idea')).toEqual({ text: '#idea', tags: ['idea'] });
	});

	it('normalises typed tags: case, #, separators, duplicates, junk and the limit', () => {
		expect(parseTagInput('#Work, home  work  ¿café?')).toEqual(['work', 'home', 'café']);
		expect(parseTagInput(Array.from({ length: 15 }, (_, i) => `t${String(i)}`).join(' '))).toHaveLength(10);
	});

	it('lists every tag in use, alphabetically', () => {
		expect(allTags([todo({ id: 'a', tags: ['work', 'b'] }), todo({ id: 'b', tags: ['a', 'work'] })])).toEqual(['a', 'b', 'work']);
	});
});

describe('filterTodos', () => {
	const list = [
		todo({ id: '1', text: 'Report', notes: 'Q4 numbers', tags: ['work'] }),
		todo({ id: '2', text: 'Groceries', tags: ['home'], status: 'Completed' }),
	];
	const ids = (todos: Todo[]) => todos.map((item) => item.id);

	it('searches notes and tags as well as text', () => {
		expect(ids(filterTodos(list, 'All', 'q4'))).toEqual(['1']);
		expect(ids(filterTodos(list, 'All', '#home'))).toEqual(['2']);
		expect(ids(filterTodos(list, 'All', 'hom'))).toEqual(['2']);
		expect(ids(filterTodos(list, 'All', '#'))).toEqual([]);
	});

	it('combines a tag with the status filter', () => {
		expect(ids(filterTodos(list, 'All', '', 'home'))).toEqual(['2']);
		expect(ids(filterTodos(list, 'Active', '', 'home'))).toEqual([]);
	});
});

describe('sortTodos', () => {
	const list = [
		todo({ id: 'none' }),
		todo({ id: 'low-soon', priority: 'low', due: '2026-12-15' }),
		todo({ id: 'high-late', priority: 'high', due: '2026-12-30' }),
		todo({ id: 'high-soon', priority: 'high', due: '2026-12-15' }),
		todo({ id: 'med' , priority: 'medium' }),
	];
	const ids = (todos: Todo[]) => todos.map((item) => item.id);

	it('sorts by due date, then priority, with no date last', () => {
		expect(ids(sortTodos(list, 'due'))).toEqual(['high-soon', 'low-soon', 'high-late', 'med', 'none']);
	});

	it('sorts by priority, then due date', () => {
		expect(ids(sortTodos(list, 'priority'))).toEqual(['high-soon', 'high-late', 'med', 'low-soon', 'none']);
	});

	it('puts timed todos first on the same day, earliest first', () => {
		const day = [
			todo({ id: 'no-time', due: '2026-12-15' }),
			todo({ id: 'late', due: '2026-12-15', time: '18:00' }),
			todo({ id: 'early', due: '2026-12-15', time: '08:30' }),
		];
		expect(ids(sortTodos(day, 'due'))).toEqual(['early', 'late', 'no-time']);
	});

	it('leaves my order, and the original array, alone', () => {
		expect(sortTodos(list, 'manual')).toBe(list);
		sortTodos(list, 'due');
		expect(ids(list)[0]).toBe('none');
	});
});

describe('repeating todos', () => {
	it('checking one off moves it to its next date and keeps it active', () => {
		const [next] = todosReducer([todo({ id: 'r', repeat: 'weekly', due: '2026-12-14' })], { type: 'toggle', id: 'r', today: '2026-12-14' });
		expect(next).toMatchObject({ status: 'Active', due: '2026-12-21' });
	});

	it('a completed repeating todo (e.g. made repeating after completion) can still be reopened', () => {
		const [next] = todosReducer([todo({ id: 'r', repeat: 'daily', status: 'Completed' })], { type: 'toggle', id: 'r', today: '2026-12-14' });
		expect(next?.status).toBe('Active');
	});
});

describe('saving and loading', () => {
	it('round-trips the new fields and leaves defaults out', () => {
		const full = todo({ id: '1', notes: 'n', tags: ['a'], repeat: 'monthly', due: '2026-12-14' });
		expect(toSaved(full)).toEqual({ id: '1', text: '1', status: 'Active', due: '2026-12-14', notes: 'n', tags: ['a'], repeat: 'monthly' });
		expect(toSaved(todo({ id: '2' }))).toEqual({ id: '2', text: '2', status: 'Active' });
		expect(parseTodos(JSON.stringify([toSaved(full)]))).toEqual([full]);
	});

	it('saves how often a todo repeats, and reads only sensible values back', () => {
		const custom = todo({ id: 'r', due: '2026-12-14', repeat: 'daily', every: 3, afterDone: true });
		expect(toSaved(custom)).toEqual({ id: 'r', text: 'r', status: 'Active', due: '2026-12-14', repeat: 'daily', every: 3, afterDone: true });
		expect(parseTodos(JSON.stringify([toSaved(custom)]))).toEqual([custom]);
		const weekdays = todo({ id: 'w', repeat: 'daily', weekdaysOnly: true });
		expect(toSaved(weekdays)).toEqual({ id: 'w', text: 'w', status: 'Active', repeat: 'daily', weekdaysOnly: true });
		expect(parseTodos(JSON.stringify([
			{ id: 'a', text: 'a', status: 'Active', repeat: 'weekly', every: 0, weekdaysOnly: true },
			{ id: 'b', text: 'b', status: 'Active', repeat: 'none', every: 4, afterDone: true },
			{ id: 'c', text: 'c', status: 'Active', repeat: 'monthly', every: 2.5 },
		]))).toEqual([todo({ id: 'a', repeat: 'weekly' }), todo({ id: 'b' }), todo({ id: 'c', repeat: 'monthly' })]);
	});

	it('moves a custom repeat by its own rule when checked off', () => {
		const list = [todo({ id: 'r', due: '2026-12-01', repeat: 'daily', every: 3, afterDone: true })];
		expect(todosReducer(list, { type: 'toggle', id: 'r', today: '2026-12-10' })[0]).toMatchObject({ due: '2026-12-13', status: 'Active' });
	});

	it('saves a due time, and drops a time that is malformed or has no date', () => {
		const timed = todo({ id: 't', due: '2026-12-15', time: '09:05' });
		expect(toSaved(timed)).toEqual({ id: 't', text: 't', status: 'Active', due: '2026-12-15', time: '09:05' });
		expect(parseTodos(JSON.stringify([toSaved(timed)]))).toEqual([timed]);
		expect(parseTodos(JSON.stringify([
			{ id: 'a', text: 'a', status: 'Active', time: '09:05' },
			{ id: 'b', text: 'b', status: 'Active', due: '2026-12-15', time: '25:00' },
		]))).toEqual([todo({ id: 'a' }), todo({ id: 'b', due: '2026-12-15' })]);
	});

	it('keeps the time when rescheduling, and drops it with the date', () => {
		const list = [todo({ id: 't', due: '2026-12-14', time: '09:00' })];
		expect(todosReducer(list, { type: 'reschedule', dues: { t: '2026-12-15' } })[0]).toMatchObject({ due: '2026-12-15', time: '09:00' });
		expect(todosReducer(list, { type: 'reschedule', dues: { t: null } })[0]).toMatchObject({ due: null, time: null });
		const [edited] = todosReducer(list, { type: 'save', id: 't', ...EMPTY_FIELDS, text: 't', due: null, time: '09:00' });
		expect(edited?.time).toBeNull();
	});

	it('repairs bad new fields instead of dropping the todo, and drops repeated ids', () => {
		const loaded = parseTodos(JSON.stringify([
			{ id: '1', text: 'A', status: 'Active', notes: 5, tags: ['Ok', 3, '##'], repeat: 'hourly' },
			{ id: '1', text: 'Duplicate', status: 'Active' },
		]));
		expect(loaded).toEqual([todo({ id: '1', text: 'A', tags: ['ok'] })]);
	});
});

describe('backups', () => {
	const list = [todo({ id: '1', text: 'A', tags: ['x'] }), todo({ id: '2', text: 'B', status: 'Completed' })];

	it('round-trips through a backup file', () => {
		const result = readBackup(makeBackup(list, new Date('2026-12-14T10:00:00Z')));
		expect(result).toEqual({ ok: true, todos: list, skipped: 0 });
		expect(JSON.parse(makeBackup(list))).toMatchObject({ format: BACKUP_FORMAT, version: 1 });
	});

	it('accepts a bare array, and counts unreadable entries it skipped', () => {
		expect(readBackup(JSON.stringify([{ id: '1', text: 'A', status: 'Active' }, { nope: true }]))).toMatchObject({ ok: true, skipped: 1 });
	});

	it.each([
		['not JSON', '{oops', 'not valid JSON'],
		['some other JSON', '{"hello": 1}', 'not a to-do list backup'],
		['a newer format', JSON.stringify({ format: BACKUP_FORMAT, version: 2, todos: [] }), 'newer version'],
		['an empty backup', JSON.stringify({ format: BACKUP_FORMAT, version: 1, todos: [] }), 'empty'],
		['only unreadable todos', JSON.stringify([{ id: 1 }]), 'could be read'],
	])('refuses %s', (_name, text, error) => {
		const result = readBackup(text);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toContain(error);
	});
});

describe('reminders', () => {
	const today = '2026-12-14';
	const list = [
		todo({ id: '1', text: 'Pay rent', due: today }),
		todo({ id: '2', text: 'Call bank', due: '2026-12-10' }),
		todo({ id: '3', text: 'Later', due: '2026-12-20' }),
		todo({ id: '4', text: 'Done', due: today, status: 'Completed' }),
	];

	it('picks active todos due today or earlier', () => {
		expect(dueTodos(list, today).map((item) => item.id)).toEqual(['1', '2']);
	});

	it('words the notification', () => {
		expect(reminderMessage(dueTodos(list, today), today)).toEqual({ title: '1 task due today, 1 task overdue', body: 'Pay rent, Call bank' });
		const many = ['a', 'b', 'c', 'd', 'e'].map((id) => todo({ id, due: today }));
		expect(reminderMessage(many, today)).toEqual({ title: '5 tasks due today', body: 'a, b, c and 2 more' });
	});
});
