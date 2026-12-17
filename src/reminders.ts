import { useCallback, useEffect, useState } from 'react';
import { clockIn, digestMessage, planReminders } from '../supabase/functions/_shared/reminders';
import type { CloudBackend } from './cloud';
import { pushSupported, subscribeDevice, unsubscribeDevice } from './push';
import { ACTIVE, type Todo } from './todos';

export const REMINDERS_KEY = 'todo-list.reminders';
/** The day a reminder was last shown, so each day gets at most one, across tabs. */
export const REMINDED_KEY = 'todo-list.reminded';

export type ReminderPermission = NotificationPermission | 'unsupported';

function read(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function write(key: string, value: string | null): void {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {
		// Storage unavailable.
	}
}

function permissionNow(): ReminderPermission {
	return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

/** Active todos due today or earlier (not deleted). */
export function dueTodos(todos: Todo[], today: string): Todo[] {
	return todos.filter((todo) => todo.status === ACTIVE && todo.deletedAt === null && todo.due !== null && todo.due <= today);
}

export function reminderMessage(due: Todo[], today: string): { title: string; body: string } {
	return digestMessage(due, today);
}

async function notify(title: string, body: string, tag: string): Promise<void> {
	const options: NotificationOptions = { body, tag, icon: `${import.meta.env.BASE_URL}icon-192.png` };
	try {
		// Mobile Chrome only allows notifications from a service worker.
		const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
		if (registration) await registration.showNotification(title, options);
		else new Notification(title, options);
	} catch {
		// Blocked or unsupported: the list itself still shows what is due.
	}
}

/** Set while this device gets push reminders, so it does not also remind locally. */
export const PUSH_KEY = 'todo-list.push';
/** Timed reminders this tab already showed (planReminders keys). */
const SHOWN_KEY = 'todo-list.reminded-times';

/** Whether this device gets reminders while the app is closed, and if not, why. */
export type PushState =
	| 'no-server' // sync is not set up, or the server has no push reminders
	| 'signed-out'
	| 'unsupported'
	| 'off'
	| 'connecting'
	| 'on'
	| 'error';

interface PushOptions {
	backend: CloudBackend | null;
	/** The signed-in user; undefined while that is still being found out. */
	userId: string | null | undefined;
}

function readList(key: string): string[] {
	try {
		const parsed: unknown = JSON.parse(read(key) ?? '[]');
		return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
	} catch {
		return [];
	}
}

/**
 * Reminders: a once-a-day summary of tasks due today or overdue, and a reminder at each todo's
 * time. While the app is open, it shows them itself. When signed in to sync and the server has
 * push reminders (see the README), the device also subscribes to push, and the server sends them
 * even while the app is closed; it then stops reminding locally, so nothing comes twice.
 */
export function useReminders(todos: Todo[], today: string, { backend, userId }: PushOptions = { backend: null, userId: null }) {
	const [enabled, setEnabled] = useState(() => read(REMINDERS_KEY) === 'on');
	const [permission, setPermission] = useState<ReminderPermission>(permissionNow);
	// What the last attempt to subscribe found, for the user it was made for.
	const [attempt, setAttempt] = useState<{ userId: string; state: 'on' | 'no-server' | 'error'; error: string | null } | null>(null);
	// Remembered from last time, so a reload does not remind locally before push is confirmed.
	const [pushWasOn, setPushWasOn] = useState(() => read(PUSH_KEY) === 'on');
	const active = enabled && permission === 'granted';
	const canPush = backend !== null && typeof userId === 'string' && pushSupported() && active;
	const push: PushState = !backend
		? 'no-server'
		: !pushSupported()
			? 'unsupported'
			: !userId
				? userId === undefined ? 'connecting' : 'signed-out'
				: !active
					? 'off'
					: attempt?.userId === userId ? attempt.state : 'connecting';
	const pushError = push === 'error' ? attempt?.error ?? null : null;
	const pushOn = push === 'on' || (pushWasOn && push === 'connecting');
	const rememberPush = useCallback((on: boolean) => {
		write(PUSH_KEY, on ? 'on' : null);
		setPushWasOn(on);
	}, []);

	useEffect(() => {
		if (!active || pushOn || read(REMINDED_KEY) === today) return;
		const due = dueTodos(todos, today);
		if (due.length === 0) return;
		write(REMINDED_KEY, today);
		const { title, body } = reminderMessage(due, today);
		void notify(title, body, 'todo-list-due');
	}, [active, pushOn, todos, today]);

	// Timed reminders while the app is open: checked every 20 seconds.
	useEffect(() => {
		if (!active || pushOn) return;
		const check = () => {
			const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
			const now = new Date();
			const plan = planReminders({
				todos: todos.filter((todo) => todo.deletedAt === null),
				timeZone,
				now,
				sent: readList(SHOWN_KEY),
				// The summary is handled above, the local way.
				lastDigest: clockIn(now, timeZone).date,
			});
			write(SHOWN_KEY, JSON.stringify(plan.sent));
			for (const message of plan.messages) void notify(message.title, message.body, message.tag);
		};
		check();
		const timer = setInterval(check, 20_000);
		return () => { clearInterval(timer); };
	}, [active, pushOn, todos]);

	// Push: subscribe while reminders are on and someone is signed in.
	useEffect(() => {
		if (!canPush) return;
		const run = { stopped: false };
		const finish = (state: 'on' | 'no-server' | 'error', error: string | null = null) => {
			if (run.stopped) return;
			rememberPush(state === 'on');
			setAttempt({ userId, state, error });
		};
		void (async () => {
			try {
				const key = await backend.pushKey();
				if (!key) {
					finish('no-server');
					return;
				}
				await backend.savePushDevice(await subscribeDevice(key));
				finish('on');
			} catch (caught) {
				finish('error', caught instanceof Error ? caught.message : String(caught));
			}
		})();
		return () => { run.stopped = true; };
	}, [canPush, backend, userId, rememberPush]);

	const enable = useCallback(async () => {
		if (typeof Notification === 'undefined') return;
		const result = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
		setPermission(result);
		if (result === 'granted') {
			write(REMINDERS_KEY, 'on');
			setEnabled(true);
		}
	}, []);

	const disable = useCallback(() => {
		write(REMINDERS_KEY, null);
		rememberPush(false);
		setEnabled(false);
		// Stop the server's reminders to this device, too.
		void unsubscribeDevice().then((endpoint) => {
			if (endpoint && backend && userId) return backend.deletePushDevice(endpoint).catch(() => undefined);
		});
	}, [backend, userId, rememberPush]);

	return { enabled: active, permission, push, pushError, enable, disable };
}
