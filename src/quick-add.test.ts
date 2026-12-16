import { describe, expect, it } from 'vitest';
import { parseQuickAdd } from './quick-add';

// A Tuesday.
const TODAY = '2026-12-15';
// Absent findings read as undefined, so a test can say a field was not found.
const parse = (input: string, ignore: Parameters<typeof parseQuickAdd>[2] = []) => ({
	due: undefined,
	time: undefined,
	priority: undefined,
	repeat: undefined,
	...parseQuickAdd(input, TODAY, ignore),
});

describe('parseQuickAdd', () => {
	it('leaves plain text alone', () => {
		expect(parseQuickAdd('Buy milk', TODAY)).toEqual({ text: 'Buy milk', tags: [], found: {} });
	});

	it('reads today, tonight and tomorrow, with or without on/by/due', () => {
		expect(parse('Call mom today')).toMatchObject({ text: 'Call mom', due: TODAY, found: { due: 'today' } });
		expect(parse('Pack tonight')).toMatchObject({ text: 'Pack', due: TODAY });
		expect(parse('Pay rent by tomorrow')).toMatchObject({ text: 'Pay rent', due: '2026-12-16', found: { due: 'by tomorrow' } });
		expect(parse('Tomorrow: dentist')).toMatchObject({ due: undefined });
		expect(parse('tmr gym')).toMatchObject({ text: 'gym', due: '2026-12-16' });
	});

	it('reads weekdays as the next such day, today included, and "next" as strictly after today', () => {
		expect(parse('Report fri')).toMatchObject({ text: 'Report', due: '2026-12-18' });
		expect(parse('Report on Friday')).toMatchObject({ text: 'Report', due: '2026-12-18' });
		expect(parse('Standup tuesday')).toMatchObject({ due: TODAY });
		expect(parse('Standup next tue')).toMatchObject({ due: '2026-12-22' });
		expect(parse('Brunch saturday')).toMatchObject({ due: '2026-12-19' });
		expect(parse('Plan monday')).toMatchObject({ due: '2026-12-21' });
	});

	it('does not read short forms that are everyday words as weekdays', () => {
		expect(parseQuickAdd('Buy sun cream', TODAY)).toEqual({ text: 'Buy sun cream', tags: [], found: {} });
		expect(parse('Sat down with Ana')).toMatchObject({ due: undefined });
		expect(parse('Read May report')).toMatchObject({ due: undefined, text: 'Read May report' });
		expect(parse("Today's agenda")).toMatchObject({ due: undefined });
	});

	it('reads next week, in N days, weeks and months', () => {
		expect(parse('Review next week')).toMatchObject({ text: 'Review', due: '2026-12-21' });
		expect(parse('Renew in 3 days')).toMatchObject({ text: 'Renew', due: '2026-12-18' });
		expect(parse('Renew in a week')).toMatchObject({ due: '2026-12-22' });
		expect(parse('Renew in 2 months')).toMatchObject({ due: '2027-02-15' });
	});

	it('reads month and day either way round, rolling past dates into next year', () => {
		expect(parse('Party dec 31')).toMatchObject({ text: 'Party', due: '2026-12-31' });
		expect(parse('Taxes April 15th')).toMatchObject({ due: '2027-04-15' });
		expect(parse('Trip 3 jan')).toMatchObject({ text: 'Trip', due: '2027-01-03' });
		expect(parse('Trip jan 3, 2028')).toMatchObject({ due: '2028-01-03' });
		expect(parse('Lunch May 5')).toMatchObject({ due: '2027-05-05' });
		expect(parse('Odd feb 30')).toMatchObject({ due: undefined, text: 'Odd feb 30' });
		expect(parse('Dentist 2027-03-01')).toMatchObject({ text: 'Dentist', due: '2027-03-01' });
		expect(parse('Dentist due 2027-03-01')).toMatchObject({ text: 'Dentist', due: '2027-03-01' });
	});

	it('reads a priority', () => {
		expect(parse('Report !high')).toMatchObject({ text: 'Report', priority: 'high', found: { priority: '!high' } });
		expect(parse('Report !med')).toMatchObject({ priority: 'medium' });
		expect(parse('Report !LOW tomorrow')).toMatchObject({ text: 'Report', priority: 'low', due: '2026-12-16' });
		expect(parse('Wow!high')).toMatchObject({ priority: undefined });
	});

	it('reads a repeat, and a weekday repeat also sets the first due date', () => {
		expect(parse('Water plants every monday')).toMatchObject({ text: 'Water plants', repeat: { repeat: 'weekly' }, due: '2026-12-21' });
		expect(parse('Stretch daily')).toMatchObject({ text: 'Stretch', repeat: { repeat: 'daily' }, due: undefined });
		expect(parse('Rent every month on dec 31')).toMatchObject({ text: 'Rent', repeat: { repeat: 'monthly' }, due: '2026-12-31' });
		expect(parse('Backup annually')).toMatchObject({ repeat: { repeat: 'yearly' } });
		expect(parse('Gym every friday next tue')).toMatchObject({ repeat: { repeat: 'weekly' }, due: '2026-12-22' });
	});

	it('reads every weekday, every N units, and after done', () => {
		expect(parse('Standup every weekday')).toMatchObject({ text: 'Standup', repeat: { repeat: 'daily', weekdaysOnly: true, every: 1, afterDone: false } });
		expect(parse('Bins every 2 weeks')).toMatchObject({ text: 'Bins', repeat: { repeat: 'weekly', every: 2 }, found: { repeat: 'every 2 weeks' } });
		expect(parse('Call grandma every other week')).toMatchObject({ text: 'Call grandma', repeat: { repeat: 'weekly', every: 2 } });
		expect(parse('Water plants every 3 days after done')).toMatchObject({ text: 'Water plants', repeat: { repeat: 'daily', every: 3, afterDone: true } });
		expect(parse('Haircut monthly after done')).toMatchObject({ text: 'Haircut', repeat: { repeat: 'monthly', every: 1, afterDone: true } });
		expect(parse('Filter every 1 month')).toMatchObject({ text: 'Filter', repeat: { repeat: 'monthly', every: 1 } });
		expect(parse('Every 0 days')).toMatchObject({ repeat: undefined });
	});

	it('keeps #tags working alongside', () => {
		expect(parseQuickAdd('Buy milk #errands tomorrow !high', TODAY)).toEqual({
			text: 'Buy milk',
			tags: ['errands'],
			due: '2026-12-16',
			priority: 'high',
			found: { due: 'tomorrow', priority: '!high' },
		});
	});

	it('leaves dismissed kinds in the text', () => {
		expect(parse('Daily standup fri', ['repeat'])).toMatchObject({ text: 'Daily standup', repeat: undefined, due: '2026-12-18' });
		expect(parse('Water every monday', ['due'])).toMatchObject({ text: 'Water', repeat: { repeat: 'weekly' }, due: undefined });
	});

	it('keeps the words when they are the whole todo', () => {
		expect(parse('tomorrow')).toMatchObject({ text: 'tomorrow', due: '2026-12-16' });
	});

	it('reads times in 12- and 24-hour form, with or without "at"', () => {
		expect(parse('Dentist fri at 3pm')).toMatchObject({ text: 'Dentist', due: '2026-12-18', time: '15:00', found: { time: 'at 3pm', due: 'fri' } });
		expect(parse('Call 9:30 am tomorrow')).toMatchObject({ text: 'Call', due: '2026-12-16', time: '09:30' });
		expect(parse('Lunch at noon')).toMatchObject({ text: 'Lunch', time: '12:00', due: undefined });
		expect(parse('Standup 12am')).toMatchObject({ time: '00:00' });
		expect(parse('Train 17:45')).toMatchObject({ text: 'Train', time: '17:45' });
		expect(parse('Meet at 11 p.m.')).toMatchObject({ text: 'Meet', time: '23:00' });
		expect(parse('Pay rent tomorrow at 9am !high')).toMatchObject({ text: 'Pay rent', due: '2026-12-16', time: '09:00', priority: 'high' });
	});

	it('leaves numbers that are not times alone', () => {
		expect(parse('Buy 3 apples')).toMatchObject({ time: undefined, text: 'Buy 3 apples' });
		expect(parse('Read 24:10 notes')).toMatchObject({ time: undefined });
		expect(parse('Score 13pm')).toMatchObject({ time: undefined });
		expect(parse('Dentist at 3pm', ['time'])).toMatchObject({ time: undefined, text: 'Dentist at 3pm' });
	});

	it('tidies punctuation left behind', () => {
		expect(parse('Call Ana tomorrow, then lunch')).toMatchObject({ text: 'Call Ana, then lunch' });
	});
});
