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

const fullDay = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' });

/** A heading for a day: "Today", "Tomorrow", "Yesterday", else "Friday, Dec 18". */
export function dayHeading(iso: string, now = new Date()): string {
	const days = daysFrom(iso, now);
	if (days === 0) return 'Today';
	if (days === 1) return 'Tomorrow';
	if (days === -1) return 'Yesterday';
	return fullDay.format(fromISO(iso));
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

// Repeat arithmetic lives with the edge functions, which need the same answers.
export { addInterval, nextDue, type Interval } from '../supabase/functions/_shared/repeat';
