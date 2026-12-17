/**
 * A user's dated todos as an iCalendar file (RFC 5545), for calendar apps to subscribe to: the
 * calendar-feed function serves it. Kept here, without Deno, so the app's tests cover it.
 *
 * - Only active todos with a due date. A todo with a time is a 30-minute event at that time; one
 *   without is an all-day event.
 * - Times are "floating": 09:00 means 09:00 wherever the calendar is, as in the app, where a time
 *   is the person's own local time. No time zone tables are needed.
 * - A repeating todo repeats in the calendar too, where the calendar can say it the same way:
 *   not "after done" (its next date is not known until it is done), nor a monthly todo on the
 *   29th to 31st or a yearly one on Feb 29 (the calendar would skip the short months, the app
 *   moves to their last day). Those show only their next date.
 */
import { readRepeat, type RepeatRule } from './repeat.ts';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Text as an iCalendar value: backslash, semicolon, comma and line breaks escaped. */
export function escapeText(text: string): string {
	return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
}

const encoder = new TextEncoder();

/** Splits a line longer than 75 octets, as the format requires, without splitting a character. */
export function foldLine(line: string): string {
	if (encoder.encode(line).length <= 75) return line;
	const parts: string[] = [];
	let current = '';
	let size = 0;
	for (const char of line) {
		const bytes = encoder.encode(char).length;
		// Continuation lines start with a space, which counts towards their 75.
		const limit = parts.length === 0 ? 75 : 74;
		if (size + bytes > limit) {
			parts.push(current);
			current = '';
			size = 0;
		}
		current += char;
		size += bytes;
	}
	parts.push(current);
	return parts.join('\r\n ');
}

const pad = (n: number) => String(n).padStart(2, '0');

function utcStamp(date: Date): string {
	return `${String(date.getUTCFullYear())}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

/** YYYY-MM-DD and a number of days → YYYYMMDD. */
function dateValue(iso: string, plusDays = 0): string {
	const [, y = '0', m = '1', d = '1'] = DATE.exec(iso) ?? [];
	const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + plusDays));
	return `${String(date.getUTCFullYear())}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
}

/** The rule as an RRULE value, or null where the calendar could not say it the app's way. */
export function recurrence(rule: RepeatRule, due: string): string | null {
	if (rule.repeat === 'none' || rule.afterDone) return null;
	const day = Number(due.slice(8, 10));
	const interval = rule.every > 1 ? `;INTERVAL=${String(rule.every)}` : '';
	switch (rule.repeat) {
		case 'daily':
			return rule.weekdaysOnly ? 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' : `FREQ=DAILY${interval}`;
		case 'weekly':
			return `FREQ=WEEKLY${interval}`;
		case 'monthly':
			return day > 28 ? null : `FREQ=MONTHLY${interval}`;
		case 'yearly':
			return due.slice(5) === '02-29' ? null : `FREQ=YEARLY${interval}`;
	}
}

/** The saved list (the JSON array the app saves) as a calendar. `now` stamps it. */
export function buildCalendar(saved: unknown, now: Date): string {
	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//todo-list//calendar feed//EN',
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		'X-WR-CALNAME:To-do list',
		// Hints, which some apps follow: look again every hour.
		'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
		'X-PUBLISHED-TTL:PT1H',
	];
	const stamp = utcStamp(now);
	const seen = new Set<string>();
	for (const value of Array.isArray(saved) ? (saved as unknown[]) : []) {
		if (typeof value !== 'object' || value === null) continue;
		const todo = value as Record<string, unknown>;
		const { id, text, status, due, time, notes, deletedAt } = todo;
		if (typeof id !== 'string' || typeof text !== 'string' || status !== 'Active') continue;
		// In Recently deleted: not on the calendar.
		if (deletedAt !== undefined && deletedAt !== null) continue;
		if (typeof due !== 'string' || !DATE.test(due) || seen.has(id)) continue;
		seen.add(id);
		const clock = typeof time === 'string' ? TIME.exec(time) : null;
		lines.push('BEGIN:VEVENT', `UID:${escapeText(id)}@todo-list`, `DTSTAMP:${stamp}`);
		if (clock) {
			const [, h = '00', min = '00'] = clock;
			const start = Number(h) * 60 + Number(min);
			const end = start + 30;
			// Past midnight the event ends the next day.
			const endDay = dateValue(due, Math.floor(end / 1440));
			lines.push(
				`DTSTART:${dateValue(due)}T${h}${min}00`,
				`DTEND:${endDay}T${pad(Math.floor((end % 1440) / 60))}${pad(end % 60)}00`,
			);
		} else {
			lines.push(`DTSTART;VALUE=DATE:${dateValue(due)}`, `DTEND;VALUE=DATE:${dateValue(due, 1)}`);
		}
		lines.push(`SUMMARY:${escapeText(text)}`);
		if (typeof notes === 'string' && notes.trim()) lines.push(`DESCRIPTION:${escapeText(notes.trim())}`);
		const rrule = recurrence(readRepeat(todo), due);
		if (rrule) lines.push(`RRULE:${rrule}`);
		lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
	}
	lines.push('END:VCALENDAR');
	return `${lines.map(foldLine).join('\r\n')}\r\n`;
}
