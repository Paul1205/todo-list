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

		await user.click(within(itemFor('todo 5')).getByRole('button', { name: 'Delete' }));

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

		await user.click(within(itemFor('A')).getByRole('button', { name: 'Delete' }));
		expect(screen.getByText('Active: 1')).toBeInTheDocument();
		expect(screen.getByText('Completed: 0')).toBeInTheDocument();
	});

	it('edits, cancels and saves a todo', async () => {
		const user = userEvent.setup();
		render(<App />);
		await addTodo(user, 'Old');

		await user.click(screen.getByRole('button', { name: 'Edit' }));
		await user.clear(screen.getByLabelText('Edit todo'));
		await user.type(screen.getByLabelText('Edit todo'), 'Discarded');
		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(screen.getByText('Old')).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Edit' }));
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
		expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
	});
});
