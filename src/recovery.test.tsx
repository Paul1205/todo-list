import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import { Board } from './board';
import { FakeServer, fakeBackend } from './fake-cloud';
import { EMPTY_FIELDS, NEW_STATE, STORAGE_KEY, parseTodos, toSaved, type Todo } from './todos';

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const todo = (id: string, overrides: Partial<Todo> = {}): Todo => ({ id, text: id, ...EMPTY_FIELDS, ...NEW_STATE, history: [], ...overrides });
const seed = (todos: Todo[]) => { localStorage.setItem(STORAGE_KEY, JSON.stringify(todos.map(toSaved))); };
const saved = () => parseTodos(localStorage.getItem(STORAGE_KEY));
const rows = () => Array.from(document.querySelectorAll('.ListCard .TodoText')).map((text) => text.textContent);

describe('Recently deleted', () => {
	it('keeps deleted todos to restore in place, or delete for good with Undo', async () => {
		const user = userEvent.setup();
		seed([todo('Milk'), todo('Bread'), todo('Eggs')]);
		render(<App />);
		expect(screen.queryByRole('button', { name: /Recently deleted/ })).toBeNull();

		await user.click(screen.getByRole('button', { name: 'Delete "Bread"' }));
		await user.click(screen.getByRole('button', { name: 'Delete "Eggs"' }));
		expect(rows()).toEqual(['Milk']);
		await user.click(screen.getByRole('button', { name: 'Recently deleted (2)' }));

		const trash = screen.getByRole('region', { name: 'Recently deleted' });
		expect(screen.getByRole('heading', { name: 'Recently deleted' })).toHaveFocus();
		expect(within(trash).getAllByRole('listitem').map((item) => item.querySelector('.TrashItem-text')?.textContent)).toEqual(['Eggs', 'Bread']);
		expect(within(trash).getAllByText('Deleted today')).toHaveLength(2);

		await user.click(within(trash).getByRole('button', { name: 'Restore "Bread"' }));
		expect(screen.getByText('Todo restored.')).toBeInTheDocument();
		await user.click(within(trash).getByRole('button', { name: 'Delete "Eggs" for good' }));
		expect(saved().map((item) => item.text)).toEqual(['Milk', 'Bread']);
		// Deleting for good can be undone too.
		await user.click(screen.getByRole('button', { name: 'Undo' }));
		expect(saved().find((item) => item.text === 'Eggs')?.deletedAt).not.toBeNull();

		await user.click(within(trash).getByRole('button', { name: 'Back to list' }));
		// Bread is back where it was.
		expect(rows()).toEqual(['Milk', 'Bread']);
		await waitFor(() => { expect(screen.getByRole('button', { name: 'Recently deleted (1)' })).toHaveFocus(); });
	});

	it('empties after confirming, and Cancel keeps everything', async () => {
		const user = userEvent.setup();
		seed([todo('A'), todo('B', { deletedAt: new Date().toISOString() }), todo('C', { deletedAt: new Date().toISOString() })]);
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Recently deleted (2)' }));
		await user.click(screen.getByRole('button', { name: 'Delete all for good…' }));
		expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(saved()).toHaveLength(3);
		await user.click(screen.getByRole('button', { name: 'Delete all for good…' }));
		expect(screen.getByText('Delete these 2 tasks for good?')).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Delete for good' }));
		expect(saved().map((item) => item.text)).toEqual(['A']);
		expect(screen.getByText('Nothing deleted.')).toBeInTheDocument();
	});

	it('forgets todos deleted more than 30 days ago when the app opens', () => {
		const longAgo = new Date(Date.now() - 31 * 86_400_000).toISOString();
		seed([todo('Old', { deletedAt: longAgo }), todo('Recent', { deletedAt: new Date().toISOString() }), todo('Live')]);
		render(<App />);
		expect(saved().map((item) => item.text)).toEqual(['Recent', 'Live']);
		expect(screen.getByRole('button', { name: 'Recently deleted (1)' })).toBeInTheDocument();
	});

	it('shows the empty list, and still the way to Recently deleted, when everything is deleted', async () => {
		const user = userEvent.setup();
		seed([todo('Only')]);
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Delete "Only"' }));
		expect(screen.getByText('Nothing on your list')).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Select' })).toBeNull();
		expect(screen.getByText('0 of 0 done')).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Recently deleted (1)' }));
		await user.click(screen.getByRole('button', { name: 'Restore all' }));
		expect(rows()).toEqual(['Only']);
	});
});

describe('earlier versions', () => {
	it('lists the versions the server kept and restores one, with Undo', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		server.put([todo('one'), todo('two'), todo('three')]);
		server.put([todo('one')]);
		const backend = fakeBackend(server);
		// The fake server keeps a version on each save; this one is the list of three.
		server.versions = [{ id: 7, savedAt: new Date().toISOString(), count: 3, saved: [todo('one'), todo('two'), todo('three')].map(toSaved) }];
		render(<Board cloud={backend} />);
		await waitFor(() => { expect(rows()).toEqual(['one']); });

		await user.click(screen.getByRole('button', { name: /^Sync and backup/ }));
		const show = await screen.findByRole('button', { name: 'Show earlier versions' });
		expect(backend.listVersions).not.toHaveBeenCalled();
		await user.click(show);
		const restore = await screen.findByRole('button', { name: /^Restore the list as it was today, .*, 3 tasks$/ });
		expect(restore).toHaveFocus();
		await user.click(restore);
		expect(backend.loadVersion).toHaveBeenCalledWith(7);
		await waitFor(() => { expect(rows()).toEqual(['one', 'two', 'three']); });
		expect(screen.getByText(/^Restored the list as it was today/, { selector: '.Toast *, .Toast' })).toBeInTheDocument();
		// And it reaches the server like any other change.
		await waitFor(() => { expect(server.texts()).toEqual(['one', 'two', 'three']); });

		await user.click(screen.getByRole('button', { name: 'Undo' }));
		expect(rows()).toEqual(['one']);
	});

	it('says when there are none, and is not offered when signed out', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const { unmount } = render(<Board cloud={fakeBackend(server)} />);
		await user.click(screen.getByRole('button', { name: /^Sync and backup/ }));
		await user.click(await screen.findByRole('button', { name: 'Show earlier versions' }));
		expect(await screen.findByText('No earlier versions yet. They are kept once the list changes.')).toBeInTheDocument();
		unmount();
		render(<Board cloud={fakeBackend(server, null)} />);
		await user.click(screen.getByRole('button', { name: /^Sync and backup/ }));
		await screen.findByRole('button', { name: /Send|Email/i });
		expect(screen.queryByRole('heading', { name: 'Earlier versions' })).toBeNull();
	});
});
