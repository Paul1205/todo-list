import { describe, expect, it } from 'vitest';
import { buildCalendar, escapeText, foldLine, recurrence } from '../supabase/functions/_shared/ics';
import { NO_REPEAT } from './todos';

const NOW = new Date('2026-12-16T10:20:30Z');

/** The events of a calendar, each as its lines, with folded lines put back together. */
function events(ics: string): string[][] {
	const lines = ics.replace(/\r\n /g, '').split('\r\n');
	const found: string[][] = [];
	let current: string[] | null = null;
	for (const line of lines) {
		if (line === 'BEGIN:VEVENT') current = [];
		else if (line === 'END:VEVENT' && current) {
			found.push(current);
			current = null;
		} else current?.push(line);
	}
	return found;
}

describe('the calendar feed', () => {
	it('lists active dated todos: all-day without a time, 30 minutes with one', () => {
		const ics = buildCalendar([
			{ id: 'a', text: 'Pay rent', status: 'Active', due: '2026-12-31' },
			{ id: 'b', text: 'Dentist', status: 'Active', due: '2026-12-18', time: '09:45', notes: 'Bring card' },
			{ id: 'c', text: 'Done', status: 'Completed', due: '2026-12-18' },
			{ id: 'd', text: 'Undated', status: 'Active' },
			{ id: 'e', text: 'Late', status: 'Active', due: '2026-12-18', time: '23:50' },
			{ id: 'a', text: 'Duplicate id', status: 'Active', due: '2026-12-01' },
			'junk',
		], NOW);
		expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
		expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
		expect(events(ics)).toEqual([
			['UID:a@todo-list', 'DTSTAMP:20261216T102030Z', 'DTSTART;VALUE=DATE:20261231', 'DTEND;VALUE=DATE:20270101', 'SUMMARY:Pay rent', 'TRANSP:TRANSPARENT'],
			['UID:b@todo-list', 'DTSTAMP:20261216T102030Z', 'DTSTART:20261218T094500', 'DTEND:20261218T101500', 'SUMMARY:Dentist', 'DESCRIPTION:Bring card', 'TRANSP:TRANSPARENT'],
			['UID:e@todo-list', 'DTSTAMP:20261216T102030Z', 'DTSTART:20261218T235000', 'DTEND:20261219T002000', 'SUMMARY:Late', 'TRANSP:TRANSPARENT'],
		]);
		expect(buildCalendar('not a list', NOW)).toContain('X-WR-CALNAME:To-do list');
	});

	it('leaves out todos in Recently deleted', () => {
		const ics = buildCalendar([{ id: 'a', text: 'Kept', status: 'Active', due: '2026-12-20' }, { id: 'b', text: 'Gone', status: 'Active', due: '2026-12-20', deletedAt: '2026-12-16T07:00:00.000Z' }], NOW);
		expect(events(ics).map((event) => event.find((line) => line.startsWith('SUMMARY:')))).toEqual(['SUMMARY:Kept']);
	});

	it('repeats where the calendar can say it the same way', () => {
		const rule = { ...NO_REPEAT };
		expect(recurrence({ ...rule, repeat: 'daily' }, '2026-12-16')).toBe('FREQ=DAILY');
		expect(recurrence({ ...rule, repeat: 'daily', weekdaysOnly: true }, '2026-12-16')).toBe('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
		expect(recurrence({ ...rule, repeat: 'weekly', every: 2 }, '2026-12-16')).toBe('FREQ=WEEKLY;INTERVAL=2');
		expect(recurrence({ ...rule, repeat: 'monthly' }, '2026-12-28')).toBe('FREQ=MONTHLY');
		expect(recurrence({ ...rule, repeat: 'yearly', every: 3 }, '2026-12-16')).toBe('FREQ=YEARLY;INTERVAL=3');
		// Not the same way: only the next date.
		expect(recurrence({ ...rule, repeat: 'monthly' }, '2026-12-31')).toBeNull();
		expect(recurrence({ ...rule, repeat: 'yearly' }, '2028-02-29')).toBeNull();
		expect(recurrence({ ...rule, repeat: 'daily', afterDone: true }, '2026-12-16')).toBeNull();
		expect(recurrence(rule, '2026-12-16')).toBeNull();
		const ics = buildCalendar([{ id: 'r', text: 'Bins', status: 'Active', due: '2026-12-16', repeat: 'weekly', every: 2 }], NOW);
		expect(events(ics)[0]).toContain('RRULE:FREQ=WEEKLY;INTERVAL=2');
	});

	it('escapes text, and folds long lines without splitting a character', () => {
		expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
		const long = `SUMMARY:${'é'.repeat(60)}`;
		const folded = foldLine(long);
		for (const line of folded.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
		expect(folded.replace(/\r\n /g, '')).toBe(long);
		expect(foldLine('short')).toBe('short');
		// A todo's text cannot inject properties or events.
		const ics = buildCalendar([{ id: 'x', text: 'Hi\r\nEND:VEVENT\r\nBEGIN:VEVENT', status: 'Active', due: '2026-12-16' }], NOW);
		expect(events(ics)).toHaveLength(1);
		expect(events(ics)[0]).toContain('SUMMARY:Hi\\nEND:VEVENT\\nBEGIN:VEVENT');
	});
});
