/**
 * The Done and Snooze buttons on a reminder: what they do to the saved list. Used by the
 * send-reminders function (it applies them while the app is closed); kept here, beside the
 * repeat rules, so the app's tests cover it too.
 */
import { clockIn } from './reminders.ts';
import { advance, readRepeat } from './repeat.ts';

export const REMINDER_ACTIONS = ['done', 'snooze'] as const;

export type ReminderAction = (typeof REMINDER_ACTIONS)[number];

export function isReminderAction(value: unknown): value is ReminderAction {
	return REMINDER_ACTIONS.includes(value as ReminderAction);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** How many completions of a repeating todo are remembered, as in the app. */
const MAX_HISTORY = 100;

/** Snooze moves a reminder this far on. */
export const SNOOZE_MINUTES = 60;

/** The todo a reminder was about, as it was when the reminder went out. */
export interface ReminderTarget {
	todoId: string;
	due: string;
	time: string;
}

export interface ActionResult {
	/** The list to save, or null when nothing changed. */
	todos: unknown[] | null;
	/**
	 * done: completed. next: a repeating todo moved to its next date. snoozed: moved on by
	 * SNOOZE_MINUTES. stale: the todo was changed, done or deleted since the reminder, so the
	 * button no longer means anything and the list is left alone.
	 */
	outcome: 'done' | 'next' | 'snoozed' | 'stale';
	/** The new due date and time, for next and snoozed. */
	due?: string;
	time?: string | null;
}

/**
 * Applies a reminder's button to a saved list (the JSON array the app saves). Only the one todo
 * changes, and only the fields the button is about; anything else in it is kept as it is.
 */
export function applyReminderAction(saved: unknown, target: ReminderTarget, action: ReminderAction, now: Date, timeZone: string): ActionResult {
	if (!Array.isArray(saved)) return { todos: null, outcome: 'stale' };
	const todos = saved as unknown[];
	const index = todos.findIndex((value) => typeof value === 'object' && value !== null && (value as Record<string, unknown>).id === target.todoId);
	const todo = todos[index] as Record<string, unknown> | undefined;
	// Act only on the todo the reminder was about: still to do, at the same date and time, and
	// not deleted since.
	if (todo?.status !== 'Active' || todo.due !== target.due || (todo.time ?? null) !== target.time || (todo.deletedAt ?? null) !== null) {
		return { todos: null, outcome: 'stale' };
	}

	let changed: Record<string, unknown>;
	let result: Omit<ActionResult, 'todos'>;
	const today = clockIn(now, timeZone).date;
	if (action === 'snooze') {
		const later = clockIn(new Date(now.getTime() + SNOOZE_MINUTES * 60_000), timeZone);
		changed = { ...todo, due: later.date, time: later.time };
		result = { outcome: 'snoozed', due: later.date, time: later.time };
	} else {
		const rule = readRepeat(todo);
		const at = now.toISOString();
		if (rule.repeat === 'none') {
			changed = { ...todo, status: 'Completed', completedAt: at };
			result = { outcome: 'done' };
		} else {
			// As when it is checked off in the app: on to its next date (its start date moving with
			// it), its checklist starting over, and the time it was done remembered.
			const start = typeof todo.start === 'string' && DATE.test(todo.start) ? todo.start : null;
			const next = advance({ ...rule, due: target.due, start }, today);
			const subtasks = Array.isArray(todo.subtasks)
				? (todo.subtasks as unknown[]).map((step) => (typeof step === 'object' && step !== null ? { ...step, done: false } : step))
				: todo.subtasks;
			const history = [...(Array.isArray(todo.history) ? (todo.history as unknown[]).filter((value) => typeof value === 'string') : []), at].slice(-MAX_HISTORY);
			changed = { ...todo, due: next.due, ...(next.start === null ? {} : { start: next.start }), history, ...(subtasks === undefined ? {} : { subtasks }) };
			result = { outcome: 'next', due: next.due, time: target.time };
		}
	}
	const next = [...todos];
	next[index] = changed;
	return { todos: next, ...result };
}
