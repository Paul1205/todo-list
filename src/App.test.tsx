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
		expect(screen.getByText('Active: 2')).toBeInTheDocument();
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
		expect(screen.getByText('Active: 1')).toBeInTheDocument();
		expect(screen.getByText('Completed: 1')).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Delete "A"' }));
		expect(screen.getByText('Active: 1')).toBeInTheDocument();
		expect(screen.getByText('Completed: 0')).toBeInTheDocument();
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
		expect(screen.getByText('Active: 0')).toBeInTheDocument();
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
});
