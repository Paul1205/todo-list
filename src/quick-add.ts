import { addInterval, dateFromISO, todayISO } from './dates';
import { NO_REPEAT, extractHashtags, type Priority, type RepeatRule } from './todos';

/**
 * Reads a due date, a priority and a repeat out of a new todo's text, the way people type them:
 * "Pay rent fri !high", "Call mom tomorrow", "Standup every weekday", "Water plants every monday",
 * "Bins every 2 weeks", "Change filter every 3 months after done", "Dentist fri at 3pm". English only. What it finds is shown before the todo is added,
 * and each finding can be dismissed, so a word that only looks like a date is easy to keep.
 */

export type QuickKind = 'due' | 'time' | 'priority' | 'repeat' | 'start';

export interface QuickAdd {
	/** The text with the recognised phrases and #tags taken out. */
	text: string;
	tags: string[];
	due?: string;
	/** HH:MM, 24-hour. Typed without a date, it is for today (the form decides that). */
	time?: string;
	priority?: Priority;
	repeat?: RepeatRule;
	/** "start mon": hidden from Today and Active until then. */
	start?: string;
	/** The words each finding came from, for showing them. */
	found: Partial<Record<QuickKind, string>>;
}

// Short forms that are also everyday words ("sun cream", "sat down", "wed") are left out.
const WEEKDAYS: Record<string, number> = {
	sunday: 0,
	mon: 1, monday: 1,
	tue: 2, tues: 2, tuesday: 2,
	weds: 3, wednesday: 3,
	thu: 4, thur: 4, thurs: 4, thursday: 4,
	fri: 5, friday: 5,
	saturday: 6,
};

const MONTHS: Record<string, number> = {
	jan: 0, january: 0,
	feb: 1, february: 1,
	mar: 2, march: 2,
	apr: 3, april: 3,
	may: 4,
	jun: 5, june: 5,
	jul: 6, july: 6,
	aug: 7, august: 7,
	sep: 8, sept: 8, september: 8,
	oct: 9, october: 9,
	nov: 10, november: 10,
	dec: 11, december: 11,
};

const WEEKDAY = Object.keys(WEEKDAYS).sort((a, b) => b.length - a.length).join('|');
const MONTH = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?`;
/** Words that introduce a date and go with it: "pay rent by friday". */
const LEAD = String.raw`(?:(?:on|by|due)\s+)?`;
/** "… after done": the next date counts from when it is checked off. */
const AFTER = String.raw`(?:\s+after\s+(?:done|completion|completing|finishing|finished))?`;
const UNIT_REPEATS = { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' } as const;

function repeatRule(rule: Partial<RepeatRule>, match: RegExpExecArray): RepeatRule {
	return { ...NO_REPEAT, ...rule, afterDone: /\safter\s/i.test(match[1] ?? '') };
}

function toISO(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function plusDays(iso: string, days: number): string {
	const date = dateFromISO(iso);
	return toISO(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days));
}

/** The first given weekday on or after today (or strictly after, for "next friday"). */
function nextWeekday(today: string, weekday: number, strictlyAfter: boolean): string {
	const from = dateFromISO(today).getDay();
	let days = (weekday - from + 7) % 7;
	if (days === 0 && strictlyAfter) days = 7;
	return plusDays(today, days);
}

/** Month and day, this year or, if that date has passed, next year. Null if no such date. */
function monthDay(today: string, month: number, day: number, year?: number): string | null {
	const thisYear = dateFromISO(today).getFullYear();
	const make = (y: number) => {
		const date = new Date(y, month, day);
		return date.getMonth() === month ? toISO(date) : null;
	};
	if (year !== undefined) return make(year);
	const candidate = make(thisYear);
	if (candidate === null) return make(thisYear + 1);
	return candidate < today ? make(thisYear + 1) : candidate;
}

interface Rule {
	kind: QuickKind;
	pattern: RegExp;
	read: (match: RegExpExecArray, today: string) => Partial<Pick<QuickAdd, 'due' | 'time' | 'priority' | 'repeat'>> | null;
}

/** Wraps a phrase so it only matches as whole words. */
function words(source: string): RegExp {
	return new RegExp(String.raw`(?:^|\s)(${source})(?=\s|$|[.,;!?])`, 'i');
}

function clock(hours: number, minutes: number): string {
	return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

const RULES: Rule[] = [
	{
		kind: 'time',
		// "3pm", "at 3:30 pm", "11 a.m."
		pattern: words(String.raw`(?:at\s+)?(\d{1,2})(?::([0-5]\d))?\s?([ap])\.?m\.?`),
		read: (match) => {
			const hour = Number(match[2]);
			if (hour < 1 || hour > 12) return null;
			const pm = (match[4] ?? '').toLowerCase() === 'p';
			return { time: clock((hour % 12) + (pm ? 12 : 0), Number(match[3] ?? 0)) };
		},
	},
	{
		kind: 'time',
		// "15:30", "at 9:00"
		pattern: words(String.raw`(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)`),
		read: (match) => ({ time: clock(Number(match[2]), Number(match[3])) }),
	},
	{
		kind: 'time',
		pattern: words(String.raw`(?:at\s+)?noon`),
		read: () => ({ time: '12:00' }),
	},
	{
		kind: 'priority',
		pattern: words(String.raw`!(high|medium|med|low)`),
		read: (match) => {
			const level = (match[2] ?? '').toLowerCase();
			return { priority: level === 'med' ? 'medium' : (level as Priority) };
		},
	},
	{
		kind: 'repeat',
		pattern: words(String.raw`every\s+(?:week|work)days?${AFTER}`),
		read: (match) => ({ repeat: repeatRule({ repeat: 'daily', weekdaysOnly: true }, match) }),
	},
	{
		kind: 'repeat',
		// "every 2 weeks", "every other day"
		pattern: words(String.raw`every\s+(other|\d{1,2})\s+(day|week|month|year)s?${AFTER}`),
		read: (match) => {
			const raw = (match[2] ?? '').toLowerCase();
			const every = raw === 'other' ? 2 : Number(raw);
			if (every < 1) return null;
			const unit = (match[3] ?? '').toLowerCase() as keyof typeof UNIT_REPEATS;
			return { repeat: repeatRule({ repeat: UNIT_REPEATS[unit], every }, match) };
		},
	},
	{
		kind: 'repeat',
		pattern: words(String.raw`every\s+(${WEEKDAY})`),
		read: (match, today) => ({ repeat: repeatRule({ repeat: 'weekly' }, match), due: nextWeekday(today, WEEKDAYS[(match[2] ?? '').toLowerCase()] ?? 0, false) }),
	},
	{
		kind: 'repeat',
		pattern: words(String.raw`(?:every\s+(day|week|month|year)|daily|weekly|monthly|yearly|annually)${AFTER}`),
		read: (match) => {
			const phrase = (match[1] ?? '').toLowerCase().split(/\s+after\s/)[0] ?? '';
			const unit = match[2]?.toLowerCase() as keyof typeof UNIT_REPEATS | undefined;
			const repeat = unit ? UNIT_REPEATS[unit] : phrase === 'annually' ? 'yearly' : (phrase as RepeatRule['repeat']);
			return { repeat: repeatRule({ repeat }, match) };
		},
	},
	{
		kind: 'due',
		pattern: words(String.raw`${LEAD}(\d{4})-(\d{2})-(\d{2})`),
		read: (match) => {
			const [year, month, day] = [Number(match[2]), Number(match[3]), Number(match[4])];
			const date = new Date(year, month - 1, day);
			return date.getMonth() === month - 1 ? { due: toISO(date) } : null;
		},
	},
	{
		kind: 'due',
		pattern: words(String.raw`${LEAD}(today|tonight|tomorrow|tmrw|tmr)`),
		read: (match, today) => ({ due: /^to(day|night)$/i.test(match[2] ?? '') ? today : plusDays(today, 1) }),
	},
	{
		kind: 'due',
		pattern: words(String.raw`${LEAD}(next\s+)?(${WEEKDAY})`),
		read: (match, today) => ({
			due: nextWeekday(today, WEEKDAYS[(match[3] ?? '').toLowerCase()] ?? 0, match[2] !== undefined),
		}),
	},
	{
		kind: 'due',
		pattern: words(String.raw`next\s+week`),
		read: (_match, today) => ({ due: nextWeekday(today, 1, true) }),
	},
	{
		kind: 'due',
		pattern: words(String.raw`in\s+(a|an|one|\d{1,3})\s+(day|days|week|weeks|month|months)`),
		read: (match, today) => {
			const raw = (match[2] ?? '').toLowerCase();
			const count = raw === 'a' || raw === 'an' || raw === 'one' ? 1 : Number(raw);
			const unit = (match[3] ?? '').toLowerCase().replace(/s$/, '');
			if (unit === 'day') return { due: plusDays(today, count) };
			if (unit === 'week') return { due: plusDays(today, count * 7) };
			let due = today;
			for (let i = 0; i < count; i++) due = addInterval(due, 'monthly');
			return { due };
		},
	},
	{
		kind: 'due',
		pattern: words(String.raw`${LEAD}(${MONTH})\.?\s+${DAY}(?:,?\s+(\d{4}))?`),
		read: (match, today) => {
			const due = monthDay(today, MONTHS[(match[2] ?? '').toLowerCase()] ?? 0, Number(match[3]), match[4] ? Number(match[4]) : undefined);
			return due ? { due } : null;
		},
	},
	{
		kind: 'due',
		pattern: words(String.raw`${LEAD}${DAY}\s+(${MONTH})\.?(?:\s+(\d{4}))?`),
		read: (match, today) => {
			const due = monthDay(today, MONTHS[(match[3] ?? '').toLowerCase()] ?? 0, Number(match[2]), match[4] ? Number(match[4]) : undefined);
			return due ? { due } : null;
		},
	},
];

/** "start", "starts on", "starting": followed by a date, the day the todo starts. */
const START = /(?:^|\s)(start(?:s|ing)?(?:\s+on)?)\s+/gi;

/** A start date ("start next monday") in the text: the date and where its words are. */
function findStart(text: string, today: string): { start: string; from: number; to: number } | null {
	for (const lead of text.matchAll(START)) {
		const rest = text.slice(lead.index + lead[0].length);
		for (const rule of RULES) {
			if (rule.kind !== 'due') continue;
			const match = rule.pattern.exec(rest);
			// Only a date right after the word counts: "start running tomorrow" is due tomorrow.
			if (match?.index !== 0) continue;
			const due = rule.read(match, today)?.due;
			if (!due) continue;
			return { start: due, from: lead.index + lead[0].indexOf(lead[1] ?? ''), to: lead.index + lead[0].length + match[0].length };
		}
	}
	return null;
}

/**
 * Parses a new todo's text. `ignore` lists the kinds the person dismissed, which are left in the
 * text. Each kind is taken from its first match only; a repeat that names a day also sets the due
 * date unless a due date is typed too.
 */
export function parseQuickAdd(input: string, today = todayISO(), ignore: readonly QuickKind[] = []): QuickAdd {
	const { text: withoutTags, tags } = extractHashtags(input);
	let text = withoutTags;
	const result: QuickAdd = { text, tags, found: {} };
	let repeatDue: string | undefined;
	const tidy = (raw: string) => raw.replace(/\s+/g, ' ').replace(/\s+([.,;!?])(?=\s|$)/g, '$1').trim();
	// Before the due dates, so "start fri" is not read as due Friday.
	const start = ignore.includes('start') ? null : findStart(text, today);
	if (start) {
		result.start = start.start;
		result.found.start = text.slice(start.from, start.to).trim();
		text = tidy(`${text.slice(0, start.from)} ${text.slice(start.to)}`);
	}
	for (const rule of RULES) {
		if (ignore.includes(rule.kind) || result.found[rule.kind] !== undefined) continue;
		const match = rule.pattern.exec(text);
		if (!match) continue;
		const value = rule.read(match, today);
		if (!value) continue;
		const phrase = match[1] ?? '';
		result.found[rule.kind] = phrase.trim();
		if (value.priority) result.priority = value.priority;
		if (value.time) result.time = value.time;
		if (value.repeat) result.repeat = value.repeat;
		if (value.due && rule.kind === 'repeat') repeatDue = value.due;
		else if (value.due) result.due = value.due;
		// The match may start with the space before the phrase; take out the phrase itself.
		const start = match.index + match[0].length - phrase.length;
		text = `${text.slice(0, start)} ${text.slice(start + phrase.length)}`;
		// Punctuation left hanging joins the word before it; "!high" and the like are left alone.
		text = tidy(text);
	}
	if (result.due === undefined && repeatDue !== undefined && !ignore.includes('due')) result.due = repeatDue;
	// A todo never ends up with no text: "tomorrow" on its own stays a todo called "tomorrow".
	result.text = text || withoutTags;
	return result;
}
