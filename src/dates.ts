/** Today's local date as YYYY-MM-DD (not UTC, which can be a different day). */
export function todayISO(now = new Date()): string {
	return toISO(now);
}

function toISO(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function fromISO(iso: string): Date {
	const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
	return new Date(y, m - 1, d);
}

/** Whole days from today to the date: negative when it is past. */
export function daysFrom(iso: string, now = new Date()): number {
	const today = fromISO(toISO(now));
	return Math.round((fromISO(iso).getTime() - today.getTime()) / 86_400_000);
}

export type DueTone = 'overdue' | 'today' | 'soon' | 'later';

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const longDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** A short human label for a due date, e.g. "Today", "Tomorrow", "Friday", "Jan 5". */
export function describeDue(iso: string, now = new Date()): { label: string; tone: DueTone } {
	const days = daysFrom(iso, now);
	const date = fromISO(iso);
	const sameYear = date.getFullYear() === now.getFullYear();
	const formatted = (sameYear ? shortDate : longDate).format(date);
	if (days < 0) return { label: days === -1 ? 'Yesterday' : formatted, tone: 'overdue' };
	if (days === 0) return { label: 'Today', tone: 'today' };
	if (days === 1) return { label: 'Tomorrow', tone: 'soon' };
	if (days < 7) return { label: weekday.format(date), tone: 'soon' };
	return { label: formatted, tone: 'later' };
}

const clockTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** A time of day (HH:MM) in the reader's own style, e.g. "3:30 PM" or "15:30". */
export function formatTime(time: string): string {
	const [hours = 0, minutes = 0] = time.split(':').map(Number);
	return clockTime.format(new Date(2000, 0, 1, hours, minutes));
}

/** The local Date at midnight for a YYYY-MM-DD string. */
export function dateFromISO(iso: string): Date {
	return fromISO(iso);
}

/** Milliseconds from `now` until the next local midnight. */
export function msUntilMidnight(now = new Date()): number {
	const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
	return next.getTime() - now.getTime();
}

export type Interval = 'daily' | 'weekly' | 'monthly' | 'yearly';

/**
 * The date one interval after `iso`. Months and years keep the day of the month where it
 * exists and otherwise use the month's last day (Jan 31 → Feb 28, Feb 29 → Feb 28 next year).
 */
export function addInterval(iso: string, interval: Interval): string {
	const date = fromISO(iso);
	const y = date.getFullYear();
	const m = date.getMonth();
	const d = date.getDate();
	switch (interval) {
		case 'daily':
			return toISO(new Date(y, m, d + 1));
		case 'weekly':
			return toISO(new Date(y, m, d + 7));
		case 'monthly':
		case 'yearly': {
			const targetYear = interval === 'yearly' ? y + 1 : y + Math.floor((m + 1) / 12);
			const targetMonth = interval === 'yearly' ? m : (m + 1) % 12;
			const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
			return toISO(new Date(targetYear, targetMonth, Math.min(d, lastDay)));
		}
	}
}

/**
 * When a repeating todo is next due, after it was done on `today`. Steps forward from its due
 * date (or today, if it has none) until the date is after today: a weekly Monday task done
 * late on Wednesday is next due the following Monday, not two days later and not in the past.
 */
export function nextDue(due: string | null, interval: Interval, today: string): string {
	let next = addInterval(due ?? today, interval);
	// ISO dates compare correctly as strings. The cap only guards against a corrupt far-past date.
	for (let i = 0; next <= today && i < 100_000; i++) next = addInterval(next, interval);
	return next;
}
