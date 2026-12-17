/**
 * When a repeating todo is next due. Shared by the app (checking a todo off) and the edge
 * functions (the Done button on a reminder, the calendar feed), so all of them agree.
 * Plain TypeScript with no imports: it runs in the browser, in Deno and in the tests.
 * Dates are local calendar dates as YYYY-MM-DD; no time zones are involved.
 */

export const REPEATS = ['none', 'daily', 'weekly', 'monthly', 'yearly'] as const;

export type Repeat = (typeof REPEATS)[number];

export type Interval = Exclude<Repeat, 'none'>;

export function isRepeat(value: unknown): value is Repeat {
	return REPEATS.includes(value as Repeat);
}

/** How a todo repeats. */
export interface RepeatRule {
	repeat: Repeat;
	/** Every this many days, weeks, months or years: 1 to MAX_EVERY. */
	every: number;
	/** With `daily`: skip Saturdays and Sundays. Ignored with any other repeat. */
	weekdaysOnly: boolean;
	/** Count from the day it is checked off, not from its due date: "3 days after I did it". */
	afterDone: boolean;
}

export const MAX_EVERY = 99;

export const NO_REPEAT: RepeatRule = { repeat: 'none', every: 1, weekdaysOnly: false, afterDone: false };

/** A rule read from a saved todo, which may be missing fields (saved before they existed) or malformed. */
export function readRepeat(saved: Record<string, unknown>): RepeatRule {
	const repeat = isRepeat(saved.repeat) ? saved.repeat : 'none';
	if (repeat === 'none') return NO_REPEAT;
	const every = typeof saved.every === 'number' && Number.isInteger(saved.every) && saved.every >= 1 && saved.every <= MAX_EVERY ? saved.every : 1;
	return {
		repeat,
		every,
		weekdaysOnly: repeat === 'daily' && saved.weekdaysOnly === true,
		afterDone: saved.afterDone === true,
	};
}

/** The rule as saved: fields at their defaults are left out, so older lists save as they did. */
export function savedRepeat({ repeat, every, weekdaysOnly, afterDone }: RepeatRule): Record<string, unknown> {
	if (repeat === 'none') return {};
	return {
		repeat,
		...(every === 1 ? {} : { every }),
		...(weekdaysOnly && repeat === 'daily' ? { weekdaysOnly: true } : {}),
		...(afterDone ? { afterDone: true } : {}),
	};
}

function toISO(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function fromISO(iso: string): Date {
	const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
	return new Date(y, m - 1, d);
}

/**
 * The date `count` intervals after `iso`. Months and years keep the day of the month where it
 * exists and otherwise use the month's last day (Jan 31 → Feb 28, Feb 29 → Feb 28 next year).
 */
export function addInterval(iso: string, interval: Interval, count = 1): string {
	const date = fromISO(iso);
	const y = date.getFullYear();
	const m = date.getMonth();
	const d = date.getDate();
	switch (interval) {
		case 'daily':
			return toISO(new Date(y, m, d + count));
		case 'weekly':
			return toISO(new Date(y, m, d + 7 * count));
		case 'monthly':
		case 'yearly': {
			const months = m + (interval === 'yearly' ? 12 * count : count);
			const targetYear = y + Math.floor(months / 12);
			const targetMonth = months % 12;
			const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
			return toISO(new Date(targetYear, targetMonth, Math.min(d, lastDay)));
		}
	}
}

/** True for Monday to Friday. */
export function isWeekday(iso: string): boolean {
	const day = fromISO(iso).getDay();
	return day !== 0 && day !== 6;
}

/** The date itself if it is a weekday, else the Monday after. */
function onWeekday(iso: string): string {
	let date = iso;
	while (!isWeekday(date)) date = addInterval(date, 'daily');
	return date;
}

/**
 * When a repeating todo is next due, after it was checked off on `today`.
 *
 * - On a schedule (the default), it steps forward from its due date (or today, if it has none)
 *   until the date is after today: a weekly Monday task done late on Wednesday is next due the
 *   following Monday, not two days later and not in the past. Months are counted from the due
 *   date each time, so a todo due on the 31st stays at the end of short months without drifting.
 * - With `afterDone`, it counts from today: every 3 days after done, checked off on the 10th, is
 *   next due on the 13th.
 * - Weekdays only moves a date that lands on a weekend to the Monday after.
 */
export function nextDue(due: string | null, rule: Pick<RepeatRule, 'repeat' | 'every' | 'weekdaysOnly' | 'afterDone'>, today: string): string {
	const interval: Interval = rule.repeat === 'none' ? 'daily' : rule.repeat;
	const every = Number.isInteger(rule.every) && rule.every >= 1 ? Math.min(rule.every, MAX_EVERY) : 1;
	const weekdays = rule.weekdaysOnly && interval === 'daily';
	const fix = (iso: string) => (weekdays ? onWeekday(iso) : iso);
	if (rule.afterDone || due === null) return fix(addInterval(today, interval, every));
	// ISO dates compare correctly as strings. The cap only guards against a corrupt far-past date.
	let next = fix(addInterval(due, interval, every));
	for (let step = 2; next <= today && step < 100_000; step++) next = fix(addInterval(due, interval, every * step));
	return next;
}

/** Whole days from one date to another (negative when `to` is earlier). Daylight saving cannot skew it. */
export function daysBetween(from: string, to: string): number {
	const utc = (iso: string) => {
		const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
		return Date.UTC(y, m - 1, d);
	};
	return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/**
 * A repeating todo done (or skipped) on `today`: its next due date, and its start date moved on
 * by as many days, so "start a week before it is due" holds for every occurrence. A start date
 * with no due date to keep a distance from is dropped.
 */
export function advance(
	todo: { due: string | null; start: string | null } & Pick<RepeatRule, 'repeat' | 'every' | 'weekdaysOnly' | 'afterDone'>,
	today: string,
): { due: string; start: string | null } {
	const due = nextDue(todo.due, todo, today);
	const start = todo.start !== null && todo.due !== null ? addInterval(todo.start, 'daily', daysBetween(todo.due, due)) : null;
	return { due, start };
}

const UNITS: Record<Interval, [string, string]> = {
	daily: ['day', 'days'],
	weekly: ['week', 'weeks'],
	monthly: ['month', 'months'],
	yearly: ['year', 'years'],
};

const SIMPLE: Record<Interval, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };

/** The unit for "every N …": "day" or "days". */
export function repeatUnit(repeat: Interval, every: number): string {
	return UNITS[repeat][every === 1 ? 0 : 1];
}

/** "Daily", "Every weekday", "Every 2 weeks", "Every 3 days after done"; "Doesn't repeat" for none. */
export function describeRepeat(rule: RepeatRule): string {
	if (rule.repeat === 'none') return "Doesn't repeat";
	let label: string;
	if (rule.weekdaysOnly && rule.repeat === 'daily') label = 'Every weekday';
	else if (rule.every === 1) label = rule.afterDone ? `Every ${UNITS[rule.repeat][0]}` : SIMPLE[rule.repeat];
	else label = `Every ${String(rule.every)} ${UNITS[rule.repeat][1]}`;
	return rule.afterDone ? `${label} after done` : label;
}
