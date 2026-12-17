import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Board } from './board';
import { clockIn } from '../supabase/functions/_shared/reminders';
import { FakeServer, fakeBackend } from './fake-cloud';
import { PUSH_KEY } from './reminders';
import { ACTIVE, EMPTY_FIELDS, STORAGE_KEY, toSaved, type Todo } from './todos';

const KEY = 'BAbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

function seed(todos: Partial<Todo>[]) {
	localStorage.setItem(STORAGE_KEY, JSON.stringify(todos.map((t, i) => toSaved({ id: String(i), text: String(i), status: ACTIVE, isEditable: false, ...EMPTY_FIELDS, completedAt: null, history: [], deletedAt: null, ...t }))));
}

function stubNotifications() {
	const shown: { title: string; body?: string }[] = [];
	const Fake = vi.fn(function (this: unknown, title: string, options?: NotificationOptions) { shown.push({ title, ...(options?.body ? { body: options.body } : {}) }); });
	Object.assign(Fake, { permission: 'granted', requestPermission: vi.fn(() => Promise.resolve('granted')) });
	vi.stubGlobal('Notification', Fake);
	return shown;
}

/** A browser with a service worker and a push service that hands out one subscription. */
function stubPush(shown: { title: string; body?: string }[] = []) {
	let subscription: { endpoint: string; options: { applicationServerKey: ArrayBuffer | null }; toJSON: () => unknown; unsubscribe: () => Promise<boolean> } | null = null;
	const pushManager = {
		getSubscription: vi.fn(() => Promise.resolve(subscription)),
		subscribe: vi.fn(({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
			subscription = {
				endpoint: 'https://push.example/device-1',
				options: { applicationServerKey: applicationServerKey.slice().buffer },
				toJSON: () => ({ keys: { p256dh: 'p256dh-key', auth: 'auth-key' } }),
				unsubscribe: vi.fn(() => {
					subscription = null;
					return Promise.resolve(true);
				}),
			};
			return Promise.resolve(subscription);
		}),
	};
	vi.stubGlobal('PushManager', function PushManager() { /* present */ });
	Object.defineProperty(navigator, 'serviceWorker', {
		configurable: true,
		value: {
			getRegistration: () => Promise.resolve({
				pushManager,
				showNotification: (title: string, options?: NotificationOptions) => {
					shown.push({ title, ...(options?.body ? { body: options.body } : {}) });
					return Promise.resolve();
				},
			}),
		},
	});
	return pushManager;
}

const openMenu = async (user: ReturnType<typeof userEvent.setup>) => {
	await user.click(await screen.findByRole('button', { name: /^(Sync and backup|Backup and reminders)/ }));
};
const toggle = () => screen.getByRole('checkbox', { name: 'Remind me about due tasks' });

beforeEach(() => { localStorage.clear(); });
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('reminders at a todo’s time', () => {
	it('come while the app is open, once', async () => {
		const shown = stubNotifications();
		const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		const { date, time } = clockIn(new Date(Date.now() - 60_000), timeZone);
		seed([{ text: 'Call the bank', due: date, time }]);
		localStorage.setItem('todo-list.reminders', 'on');
		// Today's summary was already shown.
		localStorage.setItem('todo-list.reminded', clockIn(new Date(), timeZone).date);
		render(<Board />);
		await waitFor(() => { expect(shown).toEqual([{ title: 'Call the bank', body: 'Due now' }]); });
		cleanup();
		render(<Board />);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(shown).toHaveLength(1);
	});
});

describe('push reminders', () => {
	it('subscribe this device when turned on while signed in, and stop when turned off', async () => {
		const user = userEvent.setup();
		const shown = stubNotifications();
		const pushManager = stubPush(shown);
		seed([{ text: 'Pay rent', due: '2000-01-01' }]);
		const backend = fakeBackend(new FakeServer());
		backend.pushKey.mockResolvedValue(KEY);
		render(<Board cloud={backend} />);
		await openMenu(user);
		await user.click(toggle());

		await waitFor(() => { expect(backend.savePushDevice).toHaveBeenCalledOnce(); });
		expect(backend.savePushDevice).toHaveBeenCalledWith({
			endpoint: 'https://push.example/device-1',
			p256dh: 'p256dh-key',
			auth: 'auth-key',
			timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		});
		expect(pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
		expect(await screen.findByText(/even when the app is closed/)).toBeInTheDocument();
		expect(localStorage.getItem(PUSH_KEY)).toBe('on');

		await user.click(toggle());
		await waitFor(() => { expect(backend.deletePushDevice).toHaveBeenCalledWith('https://push.example/device-1'); });
		expect(localStorage.getItem(PUSH_KEY)).toBeNull();
		// Turning reminders on shows today's summary at once, before push is set up; from then on
		// the server sends them.
		expect(shown).toEqual([{ title: '1 task overdue', body: 'Pay rent' }]);
	});

	it('does not remind locally on a device that gets push reminders', async () => {
		const shown = stubNotifications();
		stubPush(shown);
		seed([{ text: 'Pay rent', due: '2000-01-01' }]);
		localStorage.setItem('todo-list.reminders', 'on');
		localStorage.setItem(PUSH_KEY, 'on');
		const backend = fakeBackend(new FakeServer());
		backend.pushKey.mockResolvedValue(KEY);
		render(<Board cloud={backend} />);
		await waitFor(() => { expect(backend.savePushDevice).toHaveBeenCalledOnce(); });
		expect(shown).toEqual([]);
	});

	it('keeps reminding locally, and says why, when the server has no push reminders or it fails', async () => {
		const user = userEvent.setup();
		stubNotifications();
		stubPush();
		const backend = fakeBackend(new FakeServer());
		backend.savePushDevice.mockRejectedValue(new Error('unknown time zone'));
		backend.pushKey.mockResolvedValue(KEY);
		render(<Board cloud={backend} />);
		await openMenu(user);
		await user.click(toggle());
		expect(toggle()).toHaveAccessibleDescription(/could not be set up: unknown time zone/);
		expect(localStorage.getItem(PUSH_KEY)).toBeNull();
	});

	it('asks to sign in when signed out, and stops on sign-out', async () => {
		const user = userEvent.setup();
		stubNotifications();
		stubPush();
		localStorage.setItem('todo-list.reminders', 'on');
		const backend = fakeBackend(new FakeServer());
		backend.pushKey.mockResolvedValue(KEY);
		render(<Board cloud={backend} />);
		await waitFor(() => { expect(backend.savePushDevice).toHaveBeenCalledOnce(); });
		await openMenu(user);
		await user.click(screen.getByRole('button', { name: 'Sign out' }));
		await waitFor(() => { expect(backend.deletePushDevice).toHaveBeenCalledWith('https://push.example/device-1'); });
		expect(toggle()).toHaveAccessibleDescription(/Sign in to sync to get them while it is closed/);
		expect(localStorage.getItem(PUSH_KEY)).toBeNull();
	});

	it('explains when this browser cannot get push reminders', async () => {
		const user = userEvent.setup();
		stubNotifications();
		localStorage.setItem('todo-list.reminders', 'on');
		render(<Board cloud={fakeBackend(new FakeServer())} />);
		await openMenu(user);
		expect(toggle()).toHaveAccessibleDescription(/add the app to the Home Screen first/);
	});
});
