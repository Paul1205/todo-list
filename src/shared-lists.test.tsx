import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { ListHost } from './list-host';
import { ALICE, BOB, FakeServer, fakeBackend } from './fake-cloud';
import { inviteLink, loadCurrentList, sharedKey } from './cloud';
import { ACTIVE, EMPTY_FIELDS, STORAGE_KEY, toSaved, type Todo } from './todos';

function todo(id: string, overrides: Partial<Todo> = {}): Todo {
	return { id, text: id, status: ACTIVE, isEditable: false, ...EMPTY_FIELDS, completedAt: null, history: [], deletedAt: null, ...overrides };
}

/** The todo texts on screen, in order. */
function rows(): string[] {
	return Array.from(document.querySelectorAll('.ListCard .TodoItem')).map((row) => row.querySelector('.TodoText')?.textContent ?? '');
}

async function addTodo(user: UserEvent, text: string) {
	await user.type(screen.getByLabelText('New todo'), `${text}{Enter}`);
}

/** The list switcher: the list's name in the header. */
function switcher(name: string) {
	return screen.findByRole('button', { name: `${name}, switch list` });
}

async function openMenu(user: UserEvent) {
	await user.click(await screen.findByRole('button', { name: /^Sync and backup/ }));
}

const WAIT = { timeout: 3000 };

/** The message across the top of the list. */
function notice(): HTMLElement {
	const found = document.querySelector<HTMLElement>('.Notice');
	if (!found) throw new Error('No notice');
	return found;
}

beforeEach(() => {
	localStorage.clear();
	sessionStorage.clear();
	window.history.replaceState(null, '', '/todo-list/');
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe('shared lists', () => {
	it('makes a shared list, keeps it apart from your own list, and switches between them', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		server.put([todo('mine', { text: 'My own task' })]);
		render(<ListHost cloud={fakeBackend(server)} />);
		await waitFor(() => { expect(rows()).toEqual(['My own task']); }, WAIT);

		await user.click(await switcher('My list'));
		const lists = screen.getByRole('dialog', { name: 'Lists' });
		expect(within(lists).getByRole('button', { name: /My list/ })).toHaveAttribute('aria-current', 'true');
		await user.click(within(lists).getByRole('button', { name: 'New shared list' }));
		await user.type(within(lists).getByLabelText('Name of the shared list'), 'Groceries{Enter}');

		// The new list is open, named in the header, with focus on its name.
		const name = await switcher('Groceries');
		await waitFor(() => { expect(name).toHaveFocus(); });
		expect(notice()).toHaveTextContent('Made "Groceries"');
		expect(rows()).toEqual([]);
		await addTodo(user, 'Milk');
		const [list] = [...server.shared.values()];
		if (!list) throw new Error('no list');
		await waitFor(() => { expect(server.sharedTexts(list.id)).toEqual(['Milk']); }, WAIT);
		expect(server.texts()).toEqual(['My own task']);
		expect(loadCurrentList()).toBe(list.id);

		// Back to your own list, and back again.
		await user.click(name);
		await user.click(within(screen.getByRole('dialog', { name: 'Lists' })).getByRole('button', { name: /My list/ }));
		await waitFor(() => { expect(rows()).toEqual(['My own task']); }, WAIT);
		expect(await switcher('My list')).toHaveFocus();
		await user.click(await switcher('My list'));
		const item = within(screen.getByRole('dialog', { name: 'Lists' })).getByRole('button', { name: /Groceries/ });
		expect(item).toHaveTextContent('Just you');
		await user.click(item);
		await waitFor(() => { expect(rows()).toEqual(['Milk']); }, WAIT);
	});

	it('shows changes others make, and theirs merge with yours', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const id = server.createShared(ALICE, 'Trip', [todo('a', { text: 'Passports' })]);
		server.join(BOB, server.invite(ALICE, id, 'new') ?? '');
		localStorage.setItem('todo-list.list', id);
		localStorage.setItem('todo-list.lists', JSON.stringify({ userId: ALICE.id, lists: server.listShared(ALICE) }));
		render(<ListHost cloud={fakeBackend(server)} />);
		await waitFor(() => { expect(rows()).toEqual(['Passports']); }, WAIT);

		act(() => { server.putShared(id, [todo('a', { text: 'Passports' }), todo('b', { text: 'Tickets' })]); });
		await waitFor(() => { expect(rows()).toEqual(['Passports', 'Tickets']); }, WAIT);
		await addTodo(user, 'Sunscreen');
		await waitFor(() => { expect(server.sharedTexts(id)).toEqual(['Passports', 'Tickets', 'Sunscreen']); }, WAIT);
		expect(localStorage.getItem(sharedKey(id))).toContain('Sunscreen');
		expect(localStorage.getItem(STORAGE_KEY) ?? '[]').not.toContain('Sunscreen');
	});

	it('invites with a link: the invited person signs in and is in the list', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const id = server.createShared(ALICE, 'Home', [todo('a', { text: 'Fix the tap' })]);
		const token = server.invite(ALICE, id, 'new') ?? '';
		window.history.replaceState(null, '', new URL(inviteLink('http://localhost/todo-list/', token)).pathname + `?join=${token}`);
		const backend = fakeBackend(server, null);
		render(<ListHost cloud={backend} />);

		// Signed out: it says what to do, and the link is gone from the address.
		await waitFor(() => { expect(notice()).toHaveTextContent('You were invited to a shared list. Sign in'); });
		expect(window.location.search).toBe('');
		backend.setUser(BOB);

		await switcher('Home');
		await waitFor(() => { expect(rows()).toEqual(['Fix the tap']); }, WAIT);
		expect(notice()).toHaveTextContent('You joined this shared list');
		expect(server.shared.get(id)?.members.map((member) => member.email)).toEqual(['alice@example.com', 'bob@example.com']);

		// The menu shows who is in it; only the owner can remove people.
		await openMenu(user);
		const menu = screen.getByRole('dialog', { name: 'Sync and backup' });
		const people = within(menu).getByRole('list', { name: '' });
		expect(within(people).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['alice@example.comowner', 'bob@example.comyou']);
		expect(within(menu).queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
		expect(within(menu).queryByRole('heading', { name: 'Earlier versions' })).not.toBeInTheDocument();
	});

	it('says so when an invite no longer works', async () => {
		const server = new FakeServer();
		window.history.replaceState(null, '', `/todo-list/?join=${crypto.randomUUID()}`);
		render(<ListHost cloud={fakeBackend(server, BOB)} />);
		expect(await screen.findByText('This invite link no longer works. Ask for a new one.')).toBeInTheDocument();
		expect(await switcher('My list')).toBeInTheDocument();
	});

	it('gets, copies and replaces the invite link, renames the list, and the owner removes people', async () => {
		const user = userEvent.setup();
		const writeText = vi.fn(() => Promise.resolve());
		Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
		const server = new FakeServer();
		const id = server.createShared(ALICE, 'Home', []);
		server.join(BOB, server.invite(ALICE, id, 'new') ?? '');
		server.invite(ALICE, id, 'off');
		localStorage.setItem('todo-list.list', id);
		localStorage.setItem('todo-list.lists', JSON.stringify({ userId: ALICE.id, lists: server.listShared(ALICE) }));
		render(<ListHost cloud={fakeBackend(server)} />);
		await switcher('Home');

		await openMenu(user);
		const menu = screen.getByRole('dialog', { name: 'Sync and backup' });
		await user.click(within(menu).getByRole('button', { name: 'Get invite link' }));
		const link = await within(menu).findByRole('textbox', { name: 'Invite link' });
		expect(link).toHaveFocus();
		const first = server.shared.get(id)?.invite;
		expect(link).toHaveValue(`https://example.com/todo-list/?join=${first ?? ''}`);
		await user.click(within(menu).getByRole('button', { name: 'Copy link' }));
		expect(writeText).toHaveBeenCalledWith(`https://example.com/todo-list/?join=${first ?? ''}`);
		await user.click(within(menu).getByRole('button', { name: 'New link' }));
		await waitFor(() => { expect(server.shared.get(id)?.invite).not.toBe(first); });
		await user.click(within(menu).getByRole('button', { name: 'Turn off' }));
		expect(await within(menu).findByText(/Invites are off/)).toBeInTheDocument();
		expect(server.shared.get(id)?.invite).toBeNull();

		await user.click(within(menu).getByRole('button', { name: 'Rename' }));
		await user.clear(within(menu).getByLabelText('Name'));
		await user.type(within(menu).getByLabelText('Name'), 'Our home{Enter}');
		await switcher('Our home');
		expect(server.shared.get(id)?.name).toBe('Our home');

		await user.click(within(menu).getByRole('button', { name: 'Remove bob@example.com from the list' }));
		await waitFor(() => { expect(server.shared.get(id)?.members.map((member) => member.userId)).toEqual([ALICE.id]); });
		expect(within(menu).queryByText('bob@example.com')).not.toBeInTheDocument();
	});

	it('leaves a list after asking, and the list passes to the next person', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const id = server.createShared(ALICE, 'Home', [todo('a')]);
		server.join(BOB, server.invite(ALICE, id, 'new') ?? '');
		localStorage.setItem('todo-list.list', id);
		localStorage.setItem('todo-list.lists', JSON.stringify({ userId: ALICE.id, lists: server.listShared(ALICE) }));
		render(<ListHost cloud={fakeBackend(server)} />);
		await switcher('Home');

		await openMenu(user);
		const menu = screen.getByRole('dialog', { name: 'Sync and backup' });
		await user.click(within(menu).getByRole('button', { name: 'Leave list…' }));
		const confirm = within(menu).getByRole('group', { name: /Leave "Home"\?/ });
		expect(confirm).toHaveTextContent('bob@example.com becomes its owner.');
		expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus();
		await user.click(within(confirm).getByRole('button', { name: 'Leave' }));

		expect(await switcher('My list')).toHaveFocus();
		expect(notice()).toHaveTextContent('You left "Home".');
		expect(server.shared.get(id)?.ownerId).toBe(BOB.id);
		expect(localStorage.getItem(sharedKey(id))).toBeNull();
		expect(loadCurrentList()).toBeNull();
	});

	it('goes back to your own list, saying why, when you are no longer in the list', async () => {
		const server = new FakeServer();
		server.put([todo('mine', { text: 'Mine' })]);
		const id = server.createShared(ALICE, 'Home', [todo('a', { text: 'Shared' })]);
		server.join(BOB, server.invite(ALICE, id, 'new') ?? '');
		localStorage.setItem('todo-list.list', id);
		localStorage.setItem('todo-list.lists', JSON.stringify({ userId: ALICE.id, lists: server.listShared(ALICE) }));
		render(<ListHost cloud={fakeBackend(server)} />);
		await waitFor(() => { expect(rows()).toEqual(['Shared']); }, WAIT);

		// Bob, now the owner, takes Alice out.
		act(() => { server.dropMember(id, ALICE.id); });
		await waitFor(() => { expect(rows()).toEqual(['Mine']); }, WAIT);
		expect(notice()).toHaveTextContent('You are no longer in "Home"');
		expect(localStorage.getItem(sharedKey(id))).toBeNull();
		await userEvent.setup().click(await switcher('My list'));
		expect(within(screen.getByRole('dialog', { name: 'Lists' })).queryByRole('button', { name: /Home/ })).not.toBeInTheDocument();
	});

	it('sends a change made just before switching lists', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const id = server.createShared(ALICE, 'Home', []);
		localStorage.setItem('todo-list.list', id);
		localStorage.setItem('todo-list.lists', JSON.stringify({ userId: ALICE.id, lists: server.listShared(ALICE) }));
		render(<ListHost cloud={fakeBackend(server)} />);
		await waitFor(() => { expect(screen.getByRole('button', { name: /all changes saved/ })).toBeInTheDocument(); }, WAIT);

		// Switch at once, before the change's save is due.
		await addTodo(user, 'Bread');
		await user.click(await switcher('Home'));
		await user.click(within(screen.getByRole('dialog', { name: 'Lists' })).getByRole('button', { name: /My list/ }));
		await waitFor(() => { expect(server.sharedTexts(id)).toEqual(['Bread']); }, WAIT);
	});

	it('signing out saves every list, then clears them all from this device', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const id = server.createShared(ALICE, 'Home', []);
		const other = server.createShared(ALICE, 'Trip', []);
		localStorage.setItem('todo-list.list', id);
		localStorage.setItem('todo-list.lists', JSON.stringify({ userId: ALICE.id, lists: server.listShared(ALICE) }));
		// A change to another list, made offline, still waiting.
		localStorage.setItem(sharedKey(other), JSON.stringify([toSaved(todo('t', { text: 'Tent' }))]));
		server.failure = 'Failed to fetch';
		render(<ListHost cloud={fakeBackend(server)} />);
		await switcher('Home');
		await addTodo(user, 'Bread');
		server.failure = null;

		await openMenu(user);
		await user.click(screen.getByRole('button', { name: 'Sign out' }));
		await waitFor(() => { expect(screen.queryByRole('button', { name: /switch list/ })).not.toBeInTheDocument(); }, WAIT);
		expect(server.sharedTexts(id)).toEqual(['Bread']);
		expect(server.sharedTexts(other)).toEqual(['Tent']);
		expect(Object.keys(localStorage).filter((key) => key.startsWith('todo-list.shared') || key === 'todo-list.lists' || key === 'todo-list.list')).toEqual([]);
		expect(rows()).toEqual([]);
	});

	it('is not offered signed out, or without sync', () => {
		render(<ListHost cloud={null} />);
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('To-do list');
		expect(screen.queryByRole('button', { name: /switch list/ })).not.toBeInTheDocument();
	});
});
