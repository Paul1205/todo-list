import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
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

function saved(): unknown {
	return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
}

/** The id of the only todo saved so far. */
function onlySavedId(): string {
	const [todo] = saved() as { id: string }[];
	if (!todo) throw new Error('Nothing saved');
	return todo.id;
}

/**
 * What the browser does when another tab writes localStorage: the value changes and this
 * tab receives a storage event (a tab never receives events for its own writes).
 */
function writeFromOtherTab(value: string | null, key: string | null = STORAGE_KEY) {
	const oldValue = localStorage.getItem(STORAGE_KEY);
	if (key === null) localStorage.clear();
	else if (value === null) localStorage.removeItem(key);
	else localStorage.setItem(key, value);
	act(() => {
		window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: value, storageArea: localStorage }));
	});
}

describe('cross-tab sync', () => {
	it('shows todos another tab saved, and does not overwrite them on the next change', async () => {
		const user = userEvent.setup();
		render(<App />);
		await addTodo(user, 'From this tab');

		// The other tab loaded "From this tab", then added its own todo and completed the first.
		const mine = onlySavedId();
		writeFromOtherTab(
			JSON.stringify([
				{ id: mine, text: 'From this tab', status: 'Completed' },
				{ id: 'other', text: 'From other tab', status: 'Active' },
			]),
		);

		expect(screen.getByText('From other tab')).toBeInTheDocument();
		expect(screen.getByText('Completed: 1')).toBeInTheDocument();

		await addTodo(user, 'Added after sync');
		expect(saved()).toEqual([
			{ id: mine, text: 'From this tab', status: 'Completed' },
			{ id: 'other', text: 'From other tab', status: 'Active' },
			expect.objectContaining({ text: 'Added after sync', status: 'Active' }),
		]);
	});

	it('empties the list when another tab clears storage', async () => {
		const user = userEvent.setup();
		render(<App />);
		await addTodo(user, 'Gone soon');

		writeFromOtherTab(null, null);

		expect(screen.queryAllByRole('listitem')).toHaveLength(0);
		expect(saved()).toEqual([]);
	});

	it('ignores other storage keys', async () => {
		const user = userEvent.setup();
		render(<App />);
		await addTodo(user, 'Stays');

		writeFromOtherTab('[]', 'some-other-app');

		expect(screen.getByText('Stays')).toBeInTheDocument();
	});

	it('keeps a todo this tab is editing in edit mode, and never saves edit mode', async () => {
		const user = userEvent.setup();
		render(<App />);
		await addTodo(user, 'Editing here');
		await user.click(screen.getByRole('button', { name: 'Edit "Editing here"' }));
		await user.type(screen.getByLabelText('Edit todo'), ' draft');

		const mine = onlySavedId();
		writeFromOtherTab(
			JSON.stringify([
				{ id: mine, text: 'Editing here', status: 'Active' },
				{ id: 'other', text: 'New elsewhere', status: 'Active' },
			]),
		);

		expect(screen.getByText('New elsewhere')).toBeInTheDocument();
		expect(screen.getByLabelText('Edit todo')).toHaveValue('Editing here draft');
		expect(saved()).toEqual([
			{ id: mine, text: 'Editing here', status: 'Active' },
			{ id: 'other', text: 'New elsewhere', status: 'Active' },
		]);
	});
});
