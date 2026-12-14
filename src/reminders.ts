import { useCallback, useEffect, useState } from 'react';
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

/** Active todos due today or earlier. */
export function dueTodos(todos: Todo[], today: string): Todo[] {
	return todos.filter((todo) => todo.status === ACTIVE && todo.due !== null && todo.due <= today);
}

export function reminderMessage(due: Todo[], today: string): { title: string; body: string } {
	const overdue = due.filter((todo) => todo.due !== null && todo.due < today).length;
	const dueToday = due.length - overdue;
	const count = (n: number) => `${String(n)} ${n === 1 ? 'task' : 'tasks'}`;
	const title = [dueToday > 0 ? `${count(dueToday)} due today` : null, overdue > 0 ? `${count(overdue)} overdue` : null]
		.filter(Boolean)
		.join(', ');
	const names = due.slice(0, 3).map((todo) => todo.text);
	const more = due.length > names.length ? ` and ${String(due.length - names.length)} more` : '';
	return { title: title.charAt(0).toUpperCase() + title.slice(1), body: names.join(', ') + more };
}

async function notify(title: string, body: string): Promise<void> {
	const options: NotificationOptions = { body, tag: 'todo-list-due', icon: `${import.meta.env.BASE_URL}icon-192.png` };
	try {
		// Mobile Chrome only allows notifications from a service worker.
		const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
		if (registration) await registration.showNotification(title, options);
		else new Notification(title, options);
	} catch {
		// Blocked or unsupported: the list itself still shows what is due.
	}
}

/**
 * A once-a-day notification about tasks due today or overdue. Browsers only run this page while
 * it is open (in a tab, or as an installed app), so a reminder comes when the app is opened, or at
 * midnight if it is left open; true push reminders would need a server.
 */
export function useReminders(todos: Todo[], today: string) {
	const [enabled, setEnabled] = useState(() => read(REMINDERS_KEY) === 'on');
	const [permission, setPermission] = useState<ReminderPermission>(permissionNow);

	useEffect(() => {
		if (!enabled || permission !== 'granted' || read(REMINDED_KEY) === today) return;
		const due = dueTodos(todos, today);
		if (due.length === 0) return;
		write(REMINDED_KEY, today);
		const { title, body } = reminderMessage(due, today);
		void notify(title, body);
	}, [enabled, permission, todos, today]);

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
		setEnabled(false);
	}, []);

	return { enabled: enabled && permission === 'granted', permission, enable, disable };
}
