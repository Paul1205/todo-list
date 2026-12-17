/**
 * What to remind someone of, and when. Shared by the app (the reminder it shows while open) and
 * the send-reminders edge function (push reminders while it is closed), so both say the same.
 * Plain TypeScript with no imports: it runs in the browser, in Deno and in the tests.
 */

/** The parts of a saved todo that reminders read. Saved todos may be missing fields, or malformed. */
export interface ReminderTodo {
	id: string;
	text: string;
	status: string;
	due: string | null;
	time: string | null;
}

export interface ReminderMessage {
	/** Unique per reminder, so each is sent once. */
	key: string;
	title: string;
	body: string;
	/** A notification with the same tag replaces the last one rather than piling up. */
	tag: string;
	/** Set when the reminder is about one todo at its time: its Done and Snooze buttons act on it. */
	target?: { todoId: string; due: string; time: string };
}

/** The morning summary goes out from this local time, until DIGEST_UNTIL. */
export const DIGEST_FROM = '09:00';
const DIGEST_UNTIL = '12:00';
/** A timed reminder missed by this much (the scheduler was down, say) is no longer worth sending. */
const LATE_LIMIT_MS = 6 * 60 * 60 * 1000;
/** More due at once than this are sent as one notification. */
const MAX_TIMED = 3;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The usable todos in a saved list (a JSON array); anything malformed is skipped. */
export function readReminderTodos(saved: unknown): ReminderTodo[] {
	if (!Array.isArray(saved)) return [];
	const todos: ReminderTodo[] = [];
	for (const value of saved as unknown[]) {
		if (typeof value !== 'object' || value === null) continue;
		const { id, text, status, due, time, deletedAt } = value as Record<string, unknown>;
		if (typeof id !== 'string' || typeof text !== 'string' || typeof status !== 'string') continue;
		// In Recently deleted: nothing to remind of.
		if (deletedAt !== undefined && deletedAt !== null) continue;
		const day = typeof due === 'string' && DATE.test(due) ? due : null;
		todos.push({ id, text, status, due: day, time: day !== null && typeof time === 'string' && TIME.test(time) ? time : null });
	}
	return todos;
}

/** Active todos due on `today` or earlier. */
export function dueBy(todos: readonly ReminderTodo[], today: string): ReminderTodo[] {
	return todos.filter((todo) => todo.status === 'Active' && todo.due !== null && todo.due <= today);
}

const count = (n: number) => `${String(n)} ${n === 1 ? 'task' : 'tasks'}`;

function list(todos: readonly ReminderTodo[]): string {
	const names = todos.slice(0, 3).map((todo) => todo.text);
	const more = todos.length > names.length ? ` and ${String(todos.length - names.length)} more` : '';
	return names.join(', ') + more;
}

/** "2 tasks due today, 1 task overdue", naming the first few. */
export function digestMessage(due: readonly ReminderTodo[], today: string): { title: string; body: string } {
	const overdue = due.filter((todo) => todo.due !== null && todo.due < today).length;
	const dueToday = due.length - overdue;
	const title = [dueToday > 0 ? `${count(dueToday)} due today` : null, overdue > 0 ? `${count(overdue)} overdue` : null]
		.filter(Boolean)
		.join(', ');
	return { title: title.charAt(0).toUpperCase() + title.slice(1), body: list(due) };
}

/** The date (YYYY-MM-DD) and time (HH:MM) on the clock in `timeZone` at `now`. */
export function clockIn(now: Date, timeZone: string): { date: string; time: string } {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
	}).formatToParts(now);
	const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '00';
	return { date: `${part('year')}-${part('month')}-${part('day')}`, time: `${part('hour')}:${part('minute')}` };
}

/** Minutes the clock in `timeZone` is ahead of UTC at `instant`. */
function offsetMinutes(instant: number, timeZone: string): number {
	const { date, time } = clockIn(new Date(instant), timeZone);
	const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
	const [h = 0, min = 0] = time.split(':').map(Number);
	const asUTC = Date.UTC(y, m - 1, d, h, min);
	return Math.round((asUTC - Math.floor(instant / 60_000) * 60_000) / 60_000);
}

/**
 * The moment the clock in `timeZone` shows `date` `time`. A time skipped when clocks go forward
 * comes out an hour later; a time that happens twice when they go back is the first one.
 */
export function instantOf(date: string, time: string, timeZone: string): number {
	const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
	const [h = 0, min = 0] = time.split(':').map(Number);
	const wall = Date.UTC(y, m - 1, d, h, min);
	// The offsets a day either side cover any change of offset on the day itself.
	const day = 24 * 60 * 60 * 1000;
	const before = wall - offsetMinutes(wall - day, timeZone) * 60_000;
	const after = wall - offsetMinutes(wall + day, timeZone) * 60_000;
	const shows = (instant: number) => {
		const shown = clockIn(new Date(instant), timeZone);
		return shown.date === date && shown.time === time;
	};
	const matches = [before, after].filter(shows);
	// Skipped time: the offset from before the change moves it forward by the size of the gap.
	return matches.length > 0 ? Math.min(...matches) : before;
}

export interface ReminderPlan {
	messages: ReminderMessage[];
	/** Set when the morning summary was considered today, sent or not: it is not considered again. */
	digestDate?: string;
	/** Keys of timed reminders already sent that still matter; the rest can be forgotten. */
	sent: string[];
}

/**
 * What to send one device now. `sent` holds the keys of timed reminders it already got, and
 * `lastDigest` the local date it last got (or skipped) the morning summary.
 */
export function planReminders({
	todos,
	timeZone,
	now,
	sent,
	lastDigest,
}: {
	todos: readonly ReminderTodo[];
	timeZone: string;
	now: Date;
	sent: readonly string[];
	lastDigest: string | null;
}): ReminderPlan {
	const clock = clockIn(now, timeZone);
	const messages: ReminderMessage[] = [];
	let digestDate: string | undefined;

	if (lastDigest !== clock.date && clock.time >= DIGEST_FROM && clock.time < DIGEST_UNTIL) {
		digestDate = clock.date;
		const due = dueBy(todos, clock.date);
		if (due.length > 0) messages.push({ key: `digest:${clock.date}`, tag: 'todo-list-due', ...digestMessage(due, clock.date) });
	}

	const already = new Set(sent);
	const timed: { todo: ReminderTodo; key: string; due: string; time: string }[] = [];
	const stillRelevant: string[] = [];
	for (const todo of todos) {
		if (todo.status !== 'Active' || todo.due === null || todo.time === null) continue;
		const key = `${todo.id}@${todo.due}T${todo.time}`;
		const at = instantOf(todo.due, todo.time, timeZone);
		const late = now.getTime() - at;
		if (already.has(key)) {
			if (late < 2 * LATE_LIMIT_MS) stillRelevant.push(key);
			continue;
		}
		if (late >= 0 && late < LATE_LIMIT_MS) timed.push({ todo, key, due: todo.due, time: todo.time });
	}

	if (timed.length > MAX_TIMED) {
		messages.push({
			key: timed.map(({ key }) => key).join(','),
			tag: 'todo-list-now',
			title: `${count(timed.length)} due now`,
			body: list(timed.map(({ todo }) => todo)),
		});
	} else {
		for (const { todo, key, due, time } of timed) {
			const target = { todoId: todo.id, due, time };
			messages.push({ key, tag: `todo-${todo.id}`, title: todo.text, body: 'Due now', target });
		}
	}

	return { messages, ...(digestDate === undefined ? {} : { digestDate }), sent: [...stillRelevant, ...timed.map(({ key }) => key)] };
}
