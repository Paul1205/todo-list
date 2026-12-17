import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { App } from './App';
import { addInterval, todayISO } from './dates';
import { STORAGE_KEY, parseTodos } from './todos';

const TODAY = todayISO();

beforeEach(() => {
	localStorage.clear();
	localStorage.setItem(STORAGE_KEY, JSON.stringify([
		{ id: 'a', text: 'Alpha', status: 'Active' },
		{ id: 'b', text: 'Beta', status: 'Active', repeat: 'daily', due: TODAY },
		{ id: 'c', text: 'Gamma', status: 'Active', tags: ['work'] },
		{ id: 'd', text: 'Delta', status: 'Completed' },
	]));
});
afterEach(() => {
	cleanup();
});

// Deleted todos stay saved, in Recently deleted, until they go for good.
const saved = () => parseTodos(localStorage.getItem(STORAGE_KEY)).filter((todo) => todo.deletedAt === null);
const byId = (id: string) => saved().find((todo) => todo.id === id);
const bar = () => screen.getByRole('toolbar', { name: 'Selected todos' });

async function selectRows(user: UserEvent, ...texts: string[]) {
	await user.click(screen.getByRole('button', { name: 'Select' }));
	for (const text of texts) await user.click(screen.getByRole('checkbox', { name: `Select "${text}"` }));
}

describe('selection mode', () => {
	it('turns the row checkboxes into selection, without checking anything off', async () => {
		const user = userEvent.setup();
		render(<App />);
		await selectRows(user, 'Alpha', 'Gamma');
		expect(within(bar()).getByText('2 selected')).toBeInTheDocument();
		expect(byId('a')?.status).toBe('Active');
		expect(screen.queryByRole('button', { name: 'Edit "Alpha"' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /^Reorder/ })).not.toBeInTheDocument();

		await user.click(within(bar()).getByRole('button', { name: 'Select all' }));
		expect(within(bar()).getByText('4 selected')).toBeInTheDocument();
		await user.click(within(bar()).getByRole('button', { name: 'Select none' }));
		expect(within(bar()).getByText('0 selected')).toBeInTheDocument();
		expect(within(bar()).getByRole('button', { name: 'Delete' })).toBeDisabled();
	});

	it('completes the selection, moving repeating todos on, with Undo', async () => {
		const user = userEvent.setup();
		render(<App />);
		await selectRows(user, 'Alpha', 'Beta', 'Delta');
		await user.click(within(bar()).getByRole('button', { name: 'Complete' }));
		expect(byId('a')?.status).toBe('Completed');
		expect(byId('b')).toMatchObject({ status: 'Active', due: addInterval(TODAY, 'daily') });
		expect(byId('d')?.status).toBe('Completed');
		await user.click(screen.getByRole('button', { name: 'Undo' }));
		expect(byId('a')?.status).toBe('Active');
		expect(byId('b')?.due).toBe(TODAY);
	});

	it('moves the selection to tomorrow and tags it, each with Undo', async () => {
		const user = userEvent.setup();
		render(<App />);
		await selectRows(user, 'Alpha', 'Gamma');
		await user.click(within(bar()).getByRole('button', { name: 'Tomorrow' }));
		expect([byId('a')?.due, byId('c')?.due]).toEqual([addInterval(TODAY, 'daily'), addInterval(TODAY, 'daily')]);

		await user.type(within(bar()).getByLabelText('Tag to add'), '#Home{Enter}');
		expect(byId('a')?.tags).toEqual(['home']);
		expect(byId('c')?.tags).toEqual(['work', 'home']);
		await user.click(screen.getByRole('button', { name: 'Undo' }));
		expect(byId('a')?.tags).toEqual([]);
		expect(byId('c')?.tags).toEqual(['work']);
	});

	it('deletes the selection, leaves selection mode, and Undo brings it all back in place', async () => {
		const user = userEvent.setup();
		render(<App />);
		await selectRows(user, 'Alpha', 'Gamma');
		await user.click(within(bar()).getByRole('button', { name: 'Delete' }));
		expect(saved().map((todo) => todo.id)).toEqual(['b', 'd']);
		expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Undo' }));
		expect(saved().map((todo) => todo.id)).toEqual(['a', 'b', 'c', 'd']);
	});

	it('acts only on selected todos still shown, and Esc or Done leaves it', async () => {
		const user = userEvent.setup();
		render(<App />);
		await selectRows(user, 'Alpha', 'Gamma');
		await user.click(screen.getByRole('button', { name: 'Active' }));
		await user.type(screen.getByRole('searchbox'), 'gam');
		expect(within(bar()).getByText('1 selected')).toBeInTheDocument();
		await user.click(within(bar()).getByRole('button', { name: 'Delete' }));
		expect(saved().map((todo) => todo.id)).toEqual(['a', 'b', 'd']);

		await user.clear(screen.getByRole('searchbox'));
		await user.click(screen.getByRole('button', { name: 'Select' }));
		expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
		await user.click(screen.getByRole('checkbox', { name: 'Select "Alpha"' }));
		await user.keyboard('{Escape}');
		expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Select' })).toHaveFocus();
		expect(screen.getByRole('checkbox', { name: 'Alpha' })).not.toBeChecked();
	});
});
