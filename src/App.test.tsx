import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { App } from './App';
import { STORAGE_KEY } from './todos';

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	cleanup();
});

async function addTodo(user: UserEvent, text: string) {
	await user.type(screen.getByLabelText('New todo'), `${text}{Enter}`);
}

/** The list item that contains the given todo text. */
function itemFor(text: string): HTMLElement {
	const item = screen.getByText(text).closest('li');
	if (!item) throw new Error(`No list item for "${text}"`);
	return item;
}

describe('App', () => {
	it('adds todos with Enter and the Add button, ignoring blank input', async () => {
		const user = userEvent.setup();
		render(<App />);

		await addTodo(user, 'Buy milk');
		await user.type(screen.getByLabelText('New todo'), 'Walk dog');
		await user.click(screen.getByRole('button', { name: 'Add' }));
		await addTodo(user, '   ');

		expect(screen.getAllByRole('listitem')).toHaveLength(2);
		expect(screen.getByText('2 active')).toBeInTheDocument();
		expect(screen.getByLabelText('New todo')).toHaveValue('   ');
		expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
	});

	it('gives every todo a unique id, so deleting one never removes another', async () => {
		const user = userEvent.setup();
		render(<App />);
		for (let i = 0; i < 30; i++) await addTodo(user, `todo ${String(i)}`);

		await user.click(screen.getByRole('button', { name: 'Delete "todo 5"' }));

		expect(screen.getAllByRole('listitem')).toHaveLength(29);
		expect(screen.queryByText('todo 5')).not.toBeInTheDocument();
	});

	it('toggles status and keeps the counters in sync', async () => {
		const user = userEvent.setup();
		render(<App />);
		await addTodo(user, 'A');
		await addTodo(user, 'B');

		const checkbox = within(itemFor('A')).getByRole('checkbox');
		await user.click(checkbox);
		expect(checkbox).toBeChecked();
		expect(screen.getByText('1 active')).toBeInTheDocument();
		expect(screen.getByText('1 completed')).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Delete "A"' }));
		expect(screen.getByText('1 active')).toBeInTheDocument();
		expect(screen.getByText('0 completed')).toBeInTheDocument();
	});

	it('edits, cancels and saves a todo', async () => {
		const user = userEvent.setup();
		render(<App />);
		await addTodo(user, 'Old');

		await user.click(screen.getByRole('button', { name: 'Edit "Old"' }));
		await user.clear(screen.getByLabelText('Edit todo'));
		await user.type(screen.getByLabelText('Edit todo'), 'Discarded');
		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(screen.getByText('Old')).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Edit "Old"' }));
		expect(screen.getByLabelText('Edit todo')).toHaveValue('Old');
		await user.clear(screen.getByLabelText('Edit todo'));
		await user.type(screen.getByLabelText('Edit todo'), '  New  {Enter}');
		expect(screen.getByText('New')).toBeInTheDocument();
		expect(screen.queryByText('Old')).not.toBeInTheDocument();
	});

	it('persists todos across reloads', async () => {
		const user = userEvent.setup();
		render(<App />);
		await addTodo(user, 'Keep me');
		await user.click(screen.getByRole('checkbox'));
		cleanup();

		render(<App />);
		expect(screen.getByText('Keep me')).toBeInTheDocument();
		expect(screen.getByRole('checkbox')).toBeChecked();
		expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')).toHaveLength(1);
	});

	it('survives corrupt storage', () => {
		localStorage.setItem(STORAGE_KEY, '{not json');
		render(<App />);
		expect(screen.getByText('0 active')).toBeInTheDocument();
	});

	it('drops malformed saved entries instead of crashing', () => {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify([
				{ id: '1', text: 'Valid', status: 'Active', isEditable: true },
				{ id: 2, text: 'Bad id', status: 'Active' },
				{ id: '3', text: 'Bad status', status: 'Done' },
				null,
			]),
		);
		render(<App />);
		expect(screen.getAllByRole('listitem')).toHaveLength(1);
		expect(screen.getByText('Valid')).toBeInTheDocument();
		// A todo saved mid-edit comes back in normal (non-edit) mode.
		expect(screen.getByRole('button', { name: 'Edit "Valid"' })).toBeInTheDocument();
	});

	describe('accessibility', () => {
		it('names each Edit and Delete button after its todo', async () => {
			const user = userEvent.setup();
			render(<App />);
			await addTodo(user, 'Buy milk');
			await addTodo(user, 'Walk dog');

			expect(within(itemFor('Buy milk')).getByRole('button', { name: 'Edit "Buy milk"' })).toBeInTheDocument();
			expect(within(itemFor('Buy milk')).getByRole('button', { name: 'Delete "Buy milk"' })).toBeInTheDocument();
			expect(within(itemFor('Walk dog')).getByRole('button', { name: 'Edit "Walk dog"' })).toBeInTheDocument();
			expect(within(itemFor('Walk dog')).getByRole('button', { name: 'Delete "Walk dog"' })).toBeInTheDocument();

			// The names follow the text when it is edited.
			await user.click(screen.getByRole('button', { name: 'Edit "Walk dog"' }));
			await user.clear(screen.getByLabelText('Edit todo'));
			await user.type(screen.getByLabelText('Edit todo'), 'Walk cat{Enter}');
			expect(screen.getByRole('button', { name: 'Delete "Walk cat"' })).toBeInTheDocument();
		});

		it('returns focus to the Edit button after save, cancel and Escape', async () => {
			const user = userEvent.setup();
			render(<App />);
			await addTodo(user, 'Old');

			await user.click(screen.getByRole('button', { name: 'Edit "Old"' }));
			expect(screen.getByLabelText('Edit todo')).toHaveFocus();
			await user.type(screen.getByLabelText('Edit todo'), ' and new{Enter}');
			expect(screen.getByRole('button', { name: 'Edit "Old and new"' })).toHaveFocus();

			await user.keyboard('{Enter}');
			await user.click(screen.getByRole('button', { name: 'Cancel' }));
			expect(screen.getByRole('button', { name: 'Edit "Old and new"' })).toHaveFocus();

			await user.keyboard('{Enter}');
			await user.keyboard('{Escape}');
			expect(screen.getByRole('button', { name: 'Edit "Old and new"' })).toHaveFocus();
		});

		it('moves focus to the next row, then the previous row, then the new-todo input after delete', async () => {
			const user = userEvent.setup();
			render(<App />);
			await addTodo(user, 'A');
			await addTodo(user, 'B');
			await addTodo(user, 'C');

			await user.click(screen.getByRole('button', { name: 'Delete "B"' }));
			expect(within(itemFor('C')).getByRole('checkbox')).toHaveFocus();

			await user.click(screen.getByRole('button', { name: 'Delete "C"' }));
			expect(within(itemFor('A')).getByRole('checkbox')).toHaveFocus();

			await user.click(screen.getByRole('button', { name: 'Delete "A"' }));
			expect(screen.getByLabelText('New todo')).toHaveFocus();
		});

		it('focuses a neighbour that is being edited via its edit input', async () => {
			const user = userEvent.setup();
			render(<App />);
			await addTodo(user, 'A');
			await addTodo(user, 'B');

			await user.click(screen.getByRole('button', { name: 'Edit "B"' }));
			await user.click(screen.getByRole('button', { name: 'Delete "A"' }));
			expect(screen.getByLabelText('Edit todo')).toHaveFocus();
		});
	});

	it('filters todos by All, Active and Completed', async () => {
		const user = userEvent.setup();
		render(<App />);
		await addTodo(user, 'A');
		await addTodo(user, 'B');
		await user.click(within(itemFor('A')).getByRole('checkbox'));

		const button = (name: string) => screen.getByRole('button', { name });
		expect(button('All')).toHaveAttribute('aria-pressed', 'true');

		await user.click(button('Active'));
		expect(button('Active')).toHaveAttribute('aria-pressed', 'true');
		expect(button('All')).toHaveAttribute('aria-pressed', 'false');
		expect(screen.getAllByRole('listitem')).toHaveLength(1);
		expect(screen.getByText('B')).toBeInTheDocument();
		// Counters always count every todo, not just the visible ones.
		expect(screen.getByText('1 active')).toBeInTheDocument();
		expect(screen.getByText('1 completed')).toBeInTheDocument();

		// Completing a todo in the Active view hides it.
		await user.click(within(itemFor('B')).getByRole('checkbox'));
		expect(screen.queryAllByRole('listitem')).toHaveLength(0);
		expect(screen.getByText('No active todos.')).toBeInTheDocument();

		await user.click(button('Completed'));
		expect(screen.getAllByRole('listitem')).toHaveLength(2);

		await user.click(button('All'));
		expect(screen.getAllByRole('listitem')).toHaveLength(2);
		expect(screen.queryByText(/^No .* todos\.$/)).not.toBeInTheDocument();
	});

	it('shows no empty-filter message when there are no todos at all', async () => {
		const user = userEvent.setup();
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Completed' }));
		expect(screen.queryByText('No completed todos.')).not.toBeInTheDocument();
	});

	it('clears completed todos and keeps active ones', async () => {
		const user = userEvent.setup();
		render(<App />);
		const clear = screen.getByRole('button', { name: 'Clear completed' });
		expect(clear).toBeDisabled();

		await addTodo(user, 'Done 1');
		await addTodo(user, 'Keep');
		await addTodo(user, 'Done 2');
		await user.click(within(itemFor('Done 1')).getByRole('checkbox'));
		await user.click(within(itemFor('Done 2')).getByRole('checkbox'));
		expect(clear).toBeEnabled();

		await user.click(clear);
		expect(screen.getAllByRole('listitem')).toHaveLength(1);
		expect(screen.getByText('Keep')).toBeInTheDocument();
		expect(screen.getByText('1 active')).toBeInTheDocument();
		expect(screen.getByText('0 completed')).toBeInTheDocument();
		expect(clear).toBeDisabled();
		// The cleared todos wait in Recently deleted.
		const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { text: string; deletedAt?: string }[];
		expect(stored.filter((todo) => !todo.deletedAt).map((todo) => todo.text)).toEqual(['Keep']);
		expect(stored.filter((todo) => todo.deletedAt).map((todo) => todo.text)).toEqual(['Done 1', 'Done 2']);
	});

	it('does not persist the filter across reloads', async () => {
		const user = userEvent.setup();
		render(<App />);
		await addTodo(user, 'A');
		await user.click(screen.getByRole('button', { name: 'Completed' }));
		expect(screen.queryAllByRole('listitem')).toHaveLength(0);
		cleanup();

		render(<App />);
		expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
		expect(screen.getByText('A')).toBeInTheDocument();
	});
});
