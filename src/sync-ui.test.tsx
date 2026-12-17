import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { Board } from './board';
import { ALICE, FakeServer, fakeBackend } from './fake-cloud';
import { loadOwner } from './cloud';
import { ACTIVE, COMPLETED, EMPTY_FIELDS, STORAGE_KEY, toSaved, type Todo } from './todos';
import { SIGNED_OUT_KEY } from './use-cloud-sync';

function todo(id: string, overrides: Partial<Todo> = {}): Todo {
	return { id, text: id, status: ACTIVE, isEditable: false, ...EMPTY_FIELDS, completedAt: null, history: [], deletedAt: null, ...overrides };
}

function saveLocally(todos: Todo[]) {
	localStorage.setItem(STORAGE_KEY, JSON.stringify(todos.map(toSaved)));
}

/** The todo texts on screen, in order. */
function rows(): string[] {
	return Array.from(document.querySelectorAll('.TodoItem')).map((row) => row.querySelector('.TodoText')?.textContent ?? '');
}

async function openSync(user: UserEvent) {
	await user.click(await screen.findByRole('button', { name: /^Sync and backup/ }));
}

async function addTodo(user: UserEvent, text: string) {
	await user.type(screen.getByLabelText('New todo'), `${text}{Enter}`);
}

const WAIT = { timeout: 3000 };

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe('sync', () => {
	it('is not offered when no Supabase project is set up', () => {
		render(<Board />);
		expect(screen.queryByRole('button', { name: /^Sync/ })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Backup and reminders' })).toBeInTheDocument();
		expect(screen.queryByRole('heading', { name: /^Sync/ })).not.toBeInTheDocument();
	});

	it('signs in with the emailed code and merges this device’s todos into the account', async () => {
		const user = userEvent.setup();
		saveLocally([todo('local', { text: 'On this device' })]);
		const server = new FakeServer();
		server.put([todo('remote', { text: 'In the account' })]);
		const backend = fakeBackend(server, null);
		render(<Board cloud={backend} />);

		await openSync(user);
		await user.type(screen.getByLabelText('Email'), 'alice@example.com');
		await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
		expect(backend.sendSignInEmail).toHaveBeenCalledWith('alice@example.com');

		// A wrong code says so and lets you try again.
		await user.type(screen.getByLabelText('Code from the email'), '000000');
		await user.click(screen.getByRole('button', { name: 'Sign in' }));
		expect(await screen.findByRole('alert')).toHaveTextContent('Token has expired or is invalid');

		await user.clear(screen.getByLabelText('Code from the email'));
		await user.type(screen.getByLabelText('Code from the email'), '123 456');
		await user.click(screen.getByRole('button', { name: 'Sign in' }));
		expect(backend.verifyCode).toHaveBeenLastCalledWith('alice@example.com', '123456');

		await waitFor(() => { expect(server.texts()).toEqual(['In the account', 'On this device']); }, WAIT);
		await waitFor(() => { expect(rows()).toEqual(['In the account', 'On this device']); }, WAIT);
		expect(await screen.findByText('Signed in as', { exact: false })).toHaveTextContent('alice@example.com');
		await waitFor(() => { expect(screen.getByText('All changes saved', { exact: false })).toBeInTheDocument(); }, WAIT);
	});

	it('rejects a code that is not digits before asking the server', async () => {
		const user = userEvent.setup();
		const backend = fakeBackend(new FakeServer(), null);
		render(<Board cloud={backend} />);
		await openSync(user);
		await user.type(screen.getByLabelText('Email'), 'alice@example.com{Enter}');
		await user.type(screen.getByLabelText('Code from the email'), 'abc{Enter}');
		expect(screen.getByRole('alert')).toHaveTextContent('6 digits');
		expect(backend.verifyCode).not.toHaveBeenCalled();
	});

	it('saves changes to the account shortly after they are made', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		render(<Board cloud={fakeBackend(server)} />);
		await openSync(user);
		await addTodo(user, 'Buy milk');
		await addTodo(user, 'Call mum');
		await waitFor(() => { expect(server.texts()).toEqual(['Buy milk', 'Call mum']); }, WAIT);
		await user.click(within(screen.getByText('Buy milk').closest('li') as HTMLElement).getByRole('checkbox'));
		await waitFor(() => { expect(server.todos[0]?.status).toBe(COMPLETED); }, WAIT);
		// Two quick adds were sent together, then the toggle.
		expect(server.revision).toBeLessThanOrEqual(3);
	});

	it('shows changes made on another device', async () => {
		const server = new FakeServer();
		server.put([todo('a', { text: 'Old' })]);
		render(<Board cloud={fakeBackend(server)} />);
		await waitFor(() => { expect(rows()).toEqual(['Old']); }, WAIT);
		act(() => { server.put([todo('a', { text: 'Renamed on phone' }), todo('b', { text: 'Added on phone' })]); });
		await waitFor(() => { expect(rows()).toEqual(['Renamed on phone', 'Added on phone']); }, WAIT);
	});

	it('merges edits made on two devices at the same time', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const both = [todo('a', { text: 'A' }), todo('b', { text: 'B' })];
		server.put(both);
		const backend = fakeBackend(server);
		render(<Board cloud={backend} />);
		await waitFor(() => { expect(rows()).toEqual(['A', 'B']); }, WAIT);
		await waitFor(() => { expect(backend.load).toHaveBeenCalled(); }, WAIT);

		// The phone renames A just before this device's save lands (and its notification is lost).
		server.beforeNextSave = () => {
			server.revision += 1;
			server.saved = [todo('a', { text: 'A from phone' }), todo('b', { text: 'B' })].map(toSaved);
		};
		await user.click(within(screen.getByText('B').closest('li') as HTMLElement).getByRole('checkbox'));

		await waitFor(() => { expect(server.texts()).toEqual(['A from phone', 'B']); }, WAIT);
		expect(server.todos[1]?.status).toBe(COMPLETED);
		await waitFor(() => { expect(rows()).toEqual(['A from phone', 'B']); }, WAIT);
	});

	it('keeps working when a sync fails, and says why', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		render(<Board cloud={fakeBackend(server)} />);
		await openSync(user);
		await waitFor(() => { expect(screen.getByText('All changes saved', { exact: false })).toBeInTheDocument(); }, WAIT);

		server.failure = 'Failed to fetch';
		await addTodo(user, 'Written while broken');
		await waitFor(() => { expect(screen.getByText('Could not sync. Failed to fetch')).toBeInTheDocument(); }, WAIT);
		expect(rows()).toEqual(['Written while broken']);

		server.failure = null;
		await user.click(screen.getByRole('button', { name: 'Sync now' }));
		await waitFor(() => { expect(server.texts()).toEqual(['Written while broken']); }, WAIT);
		expect(screen.getByText('All changes saved', { exact: false })).toBeInTheDocument();
	});

	it('shows the sync state on the menu button, and the menu closes with Esc', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		render(<Board cloud={fakeBackend(server)} />);
		const button = await screen.findByRole('button', { name: /^Sync and backup/ });
		const dot = () => button.querySelector('.AppMenu-dot')?.getAttribute('data-status');
		await waitFor(() => { expect(button).toHaveAccessibleName('Sync and backup, all changes saved'); }, WAIT);
		expect(dot()).toBe('synced');

		server.failure = 'Failed to fetch';
		await addTodo(user, 'Written while broken');
		await waitFor(() => { expect(button).toHaveAccessibleName('Sync and backup, sync failed'); }, WAIT);
		expect(dot()).toBe('error');

		expect(button).toHaveAttribute('aria-expanded', 'false');
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		await user.click(button);
		expect(button).toHaveAttribute('aria-expanded', 'true');
		expect(screen.getByRole('dialog', { name: 'Sync and backup' })).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Sync now' }));
		await user.keyboard('{Escape}');
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(button).toHaveFocus();
	});

	it('keeps focus on Sync now while it syncs, and Esc still closes the menu', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const backend = fakeBackend(server);
		render(<Board cloud={backend} />);
		const button = await screen.findByRole('button', { name: /^Sync and backup/ });
		await waitFor(() => { expect(button).toHaveAccessibleName('Sync and backup, all changes saved'); }, WAIT);
		// The next sync waits until the end of the test, so the menu is still syncing when Esc is
		// pressed. (It must finish: a sync holds the lock every later sync waits for.)
		let finishSync: () => void = () => undefined;
		backend.load.mockImplementationOnce(() => new Promise((resolve) => { finishSync = () => { resolve(server.load()); }; }));
		await user.click(button);
		const syncNow = screen.getByRole('button', { name: 'Sync now' });
		await user.click(syncNow);
		await waitFor(() => { expect(button).toHaveAccessibleName('Sync and backup, saving'); }, WAIT);
		expect(syncNow).toHaveFocus();
		expect(syncNow).toHaveAttribute('aria-disabled', 'true');
		await user.keyboard('{Escape}');
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(button).toHaveFocus();
		finishSync();
		await waitFor(() => { expect(button).toHaveAccessibleName('Sync and backup, all changes saved'); }, WAIT);
	});

	it('keeps a half-finished sign-in when the menu is closed and opened again', async () => {
		const user = userEvent.setup();
		render(<Board cloud={fakeBackend(new FakeServer(), null)} />);
		const button = await screen.findByRole('button', { name: 'Sync and backup' });
		expect(button.querySelector('.AppMenu-dot')).toBeNull();
		await user.click(button);
		await user.type(screen.getByLabelText('Email'), 'alice@example.com');
		await user.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
		await user.click(button);
		await user.click(button);
		expect(screen.getByLabelText('Code from the email')).toBeInTheDocument();
	});

	it('deletes the account after asking, and this device keeps its list', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const backend = fakeBackend(server);
		render(<Board cloud={backend} />);
		await openSync(user);
		await addTodo(user, 'Keep me');
		await waitFor(() => { expect(server.texts()).toEqual(['Keep me']); }, WAIT);

		await user.click(screen.getByRole('button', { name: 'Delete account…' }));
		expect(screen.getByRole('button', { name: 'Keep account' })).toHaveFocus();
		await user.click(screen.getByRole('button', { name: 'Keep account' }));
		expect(backend.deleteAccount).not.toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'Delete account…' })).toHaveFocus();

		await user.click(screen.getByRole('button', { name: 'Delete account…' }));
		await user.click(screen.getByRole('button', { name: 'Delete account' }));
		await waitFor(() => { expect(screen.getByLabelText('Email')).toBeInTheDocument(); }, WAIT);
		expect(backend.deleteAccount).toHaveBeenCalledTimes(1);
		expect(backend.signOut).toHaveBeenCalled();
		expect(server.texts()).toEqual([]);
		expect(rows()).toEqual(['Keep me']);
		expect(loadOwner()).toBeNull();
		// Still working as a list of its own.
		await addTodo(user, 'Later');
		expect(rows()).toEqual(['Keep me', 'Later']);
		expect(server.texts()).toEqual([]);
	});

	it('signs out by itself, keeping its list, when the account was deleted on another device', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const backend = fakeBackend(server);
		render(<Board cloud={backend} />);
		await openSync(user);
		await addTodo(user, 'Mine');
		await waitFor(() => { expect(server.texts()).toEqual(['Mine']); }, WAIT);

		server.deleteAccount();
		await addTodo(user, 'After');
		expect(await screen.findByText(/^Your account was deleted on another device/, undefined, WAIT)).toBeInTheDocument();
		expect(screen.getByLabelText('Email')).toBeInTheDocument();
		expect(backend.signOut).toHaveBeenCalled();
		expect(rows()).toEqual(['Mine', 'After']);
		expect(loadOwner()).toBeNull();
	});

	it('stays signed in and says why when deleting the account fails', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const backend = fakeBackend(server);
		render(<Board cloud={backend} />);
		await openSync(user);
		await waitFor(() => { expect(screen.getByText('All changes saved', { exact: false })).toBeInTheDocument(); }, WAIT);
		server.failure = 'Failed to fetch';
		await user.click(screen.getByRole('button', { name: 'Delete account…' }));
		await user.click(screen.getByRole('button', { name: 'Delete account' }));
		expect(await screen.findByRole('alert')).toHaveTextContent('Failed to fetch');
		expect(screen.getByText('Signed in as', { exact: false })).toBeInTheDocument();
		expect(backend.signOut).not.toHaveBeenCalled();
	});

	it('says it is offline rather than failing when there is no connection', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		server.failure = 'Failed to fetch';
		vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
		render(<Board cloud={fakeBackend(server)} />);
		await openSync(user);
		await waitFor(() => { expect(screen.getByText(/^Offline\. Your changes are kept/)).toBeInTheDocument(); }, WAIT);
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('saves, then signs out and clears the list from this device', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const backend = fakeBackend(server);
		render(<Board cloud={backend} />);
		await openSync(user);
		await addTodo(user, 'Private');
		await user.click(screen.getByRole('button', { name: 'Sign out' }));

		await waitFor(() => { expect(backend.signOut).toHaveBeenCalled(); }, WAIT);
		expect(server.texts()).toEqual(['Private']);
		expect(rows()).toEqual([]);
		expect(localStorage.getItem(STORAGE_KEY)).toBe('[]');
		expect(screen.getByLabelText('Email')).toBeInTheDocument();
	});

	it('stays signed in, with the list, when the last changes cannot be saved', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const backend = fakeBackend(server);
		render(<Board cloud={backend} />);
		await openSync(user);
		await addTodo(user, 'Unsaved');
		server.failure = 'Failed to fetch';
		await user.click(screen.getByRole('button', { name: 'Sign out' }));

		expect(await screen.findByRole('alert', {}, WAIT)).toHaveTextContent('could not be saved, so you are still signed in');
		expect(backend.signOut).not.toHaveBeenCalled();
		expect(rows()).toEqual(['Unsaved']);
	});

	it('saves a change another tab makes while signing out, before clearing the device', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		render(<Board cloud={fakeBackend(server)} />);
		await openSync(user);
		await addTodo(user, 'Mine');
		// Another tab adds a todo while this tab's final save is on its way.
		server.beforeNextSave = () => {
			const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown[];
			localStorage.setItem(STORAGE_KEY, JSON.stringify([...saved, toSaved(todo('t', { text: 'From the other tab' }))]));
		};
		await user.click(screen.getByRole('button', { name: 'Sign out' }));
		await waitFor(() => { expect(screen.getByLabelText('Email')).toBeInTheDocument(); }, WAIT);
		expect(server.texts()).toEqual(['Mine', 'From the other tab']);
		expect(localStorage.getItem(STORAGE_KEY)).toBe('[]');
	});

	it('stays signed in, and gets the list back, if signing out itself fails', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		server.put([todo('a', { text: 'Kept' })]);
		const backend = fakeBackend(server);
		backend.signOut.mockRejectedValueOnce(new Error('Failed to fetch'));
		render(<Board cloud={backend} />);
		await waitFor(() => { expect(rows()).toEqual(['Kept']); }, WAIT);
		await openSync(user);
		await user.click(screen.getByRole('button', { name: 'Sign out' }));
		expect(await screen.findByRole('alert', {}, WAIT)).toHaveTextContent('Your list is saved, but signing out failed: Failed to fetch');
		expect(screen.getByText('Signed in as', { exact: false })).toBeInTheDocument();
		await waitFor(() => { expect(rows()).toEqual(['Kept']); }, WAIT);
		expect(server.texts()).toEqual(['Kept']);
	});

	it('shows the account’s list, not the one another account left behind', async () => {
		saveLocally([todo('bob', { text: "Bob's" })]);
		localStorage.setItem('todo-list.sync.owner', 'someone-else');
		const server = new FakeServer();
		server.put([todo('alice', { text: "Alice's" })]);
		render(<Board cloud={fakeBackend(server)} />);
		await waitFor(() => { expect(rows()).toEqual(["Alice's"]); }, WAIT);
		expect(server.texts()).toEqual(["Alice's"]);
	});

	it('stops syncing when another tab signs out', async () => {
		const server = new FakeServer();
		server.put([todo('a', { text: 'Shared' })]);
		const backend = fakeBackend(server);
		render(<Board cloud={backend} />);
		await waitFor(() => { expect(rows()).toEqual(['Shared']); }, WAIT);

		act(() => {
			window.dispatchEvent(new StorageEvent('storage', { key: SIGNED_OUT_KEY, newValue: ALICE.id, storageArea: localStorage }));
		});
		const loads = backend.load.mock.calls.length;
		act(() => { server.put([todo('a', { text: 'Changed after sign-out' })]); });
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(backend.load.mock.calls.length).toBe(loads);
		expect(rows()).toEqual(['Shared']);
	});
});
