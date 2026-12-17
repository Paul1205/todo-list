import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import { addInterval, todayISO } from './dates';
import { EMPTY_FIELDS, NEW_STATE, STORAGE_KEY, parseTodos, toSaved, type Todo } from './todos';

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const TODAY = todayISO();
const todo = (id: string, overrides: Partial<Todo> = {}): Todo => ({ id, text: id, ...EMPTY_FIELDS, ...NEW_STATE, history: [], ...overrides });
const seed = (todos: Todo[]) => { localStorage.setItem(STORAGE_KEY, JSON.stringify(todos.map(toSaved))); };
const saved = () => parseTodos(localStorage.getItem(STORAGE_KEY));
const byText = (text: string) => saved().find((item) => item.text === text);
const rows = () => Array.from(document.querySelectorAll('.ListCard .TodoText')).map((text) => text.textContent);
const row = (text: string) => {
	const item = screen.getByText(text, { selector: '.TodoText' }).closest('li');
	if (!item) throw new Error(`No row for ${text}`);
	return item;
};

describe('skipping a repeating todo', () => {
	it('moves it to its next date without counting it as done, with Undo', async () => {
		const user = userEvent.setup();
		seed([todo('Gym', { repeat: 'weekly', due: TODAY }), todo('Once', { due: TODAY })]);
		render(<App />);
		// Only repeating todos can be skipped.
		expect(within(row('Once')).queryByRole('button', { name: /Skip/ })).toBeNull();
		await user.click(within(row('Gym')).getByRole('button', { name: 'Skip "Gym" this time' }));
		expect(byText('Gym')).toMatchObject({ due: addInterval(TODAY, 'weekly'), history: [], status: 'Active' });
		expect(screen.getByText(/^Skipped "Gym", next due/, { selector: '.Toast *, .Toast' })).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Undo' }));
		expect(byText('Gym')?.due).toBe(TODAY);
	});

	it('skips the selected repeating todos from the bulk bar', async () => {
		const user = userEvent.setup();
		seed([todo('Gym', { repeat: 'daily', due: TODAY }), todo('Bins', { repeat: 'weekly', due: TODAY }), todo('Once', { due: TODAY })]);
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Select' }));
		const bar = screen.getByRole('toolbar', { name: 'Selected todos' });
		expect(within(bar).queryByRole('button', { name: 'Skip' })).toBeNull();
		await user.click(screen.getByRole('checkbox', { name: 'Select "Gym"' }));
		await user.click(screen.getByRole('checkbox', { name: 'Select "Once"' }));
		await user.click(within(bar).getByRole('button', { name: 'Skip' }));
		expect(byText('Gym')?.due).toBe(addInterval(TODAY, 'daily'));
		expect(byText('Once')?.due).toBe(TODAY);
		expect(byText('Bins')?.due).toBe(TODAY);
	});
});

describe('start dates', () => {
	it('hides a todo from Today and Active until it starts, and shows when in All', async () => {
		const user = userEvent.setup();
		render(<App />);
		await user.type(screen.getByRole('textbox', { name: 'New todo' }), 'Renew passport start tomorrow');
		expect(Array.from(document.querySelectorAll('.QuickChip')).map((chip) => chip.textContent.replace('×', ''))).toEqual(['Starts Tomorrow']);
		await user.keyboard('{Enter}');
		expect(byText('Renew passport')?.start).toBe(addInterval(TODAY, 'daily'));
		expect(row('Renew passport').querySelector('.Chip--start')?.textContent).toBe('Starts Tomorrow');
		expect(screen.getByRole('checkbox', { name: 'Renew passport' })).toHaveAccessibleDescription(/Starts Tomorrow/);

		await user.click(screen.getByRole('button', { name: 'Active' }));
		expect(rows()).toEqual([]);

		// Edited to start today: it shows up.
		await user.click(screen.getByRole('button', { name: 'All' }));
		await user.click(screen.getByRole('button', { name: 'Edit "Renew passport"' }));
		const start = screen.getByLabelText('Start date');
		await user.clear(start);
		await user.type(start, TODAY);
		await user.click(screen.getByRole('button', { name: 'Save' }));
		expect(byText('Renew passport')?.start).toBe(TODAY);
		await user.click(screen.getByRole('button', { name: 'Active' }));
		expect(rows()).toEqual(['Renew passport']);
	});
});

describe('the Completed view', () => {
	it('lists what was done by day, says how much was done this week, and shows repeats done lately', async () => {
		const user = userEvent.setup();
		const now = new Date().toISOString();
		const yesterday = new Date(Date.now() - 86_400_000).toISOString();
		seed([
			todo('Old one', { status: 'Completed' }),
			todo('Earlier today', { status: 'Completed', completedAt: now }),
			todo('Yesterday', { status: 'Completed', completedAt: yesterday }),
			todo('Water plants', { repeat: 'daily', due: TODAY, history: [yesterday] }),
		]);
		render(<App />);
		expect(within(row('Water plants')).getByText('1× in 30 days')).toBeInTheDocument();
		expect(screen.getByRole('checkbox', { name: 'Water plants' })).toHaveAccessibleDescription(/Done once in the last 30 days/);

		await user.click(screen.getByRole('checkbox', { name: 'Water plants' }));
		expect(byText('Water plants')?.history).toHaveLength(2);

		await user.click(screen.getByRole('button', { name: 'Completed' }));
		expect(screen.getByText('4 tasks done in the last 7 days, repeats included.')).toBeInTheDocument();
		const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent.replace(/\d+, \d+ todos?$/, ''));
		expect(headings).toEqual(['Today', 'Yesterday', 'Earlier']);
		expect(within(screen.getByRole('region', { name: /^Today/ })).getByText('Earlier today')).toBeInTheDocument();
	});
});

describe('keyboard shortcuts', () => {
	it('moves between tasks with J and K and acts on the focused one', async () => {
		const user = userEvent.setup();
		seed([todo('First', { due: addInterval(TODAY, 'daily') }), todo('Second', { repeat: 'daily', due: TODAY }), todo('Third')]);
		render(<App />);
		await user.keyboard('j');
		expect(screen.getByRole('checkbox', { name: 'First' })).toHaveFocus();
		await user.keyboard('jj');
		expect(screen.getByRole('checkbox', { name: 'Third' })).toHaveFocus();
		await user.keyboard('k');
		expect(screen.getByRole('checkbox', { name: 'Second' })).toHaveFocus();

		await user.keyboard('s');
		expect(byText('Second')?.due).toBe(addInterval(TODAY, 'daily'));
		await user.keyboard('k');
		await user.keyboard('t');
		expect(byText('First')?.due).toBe(TODAY);
		await user.keyboard('x');
		expect(byText('First')?.status).toBe('Completed');

		await user.keyboard('e');
		expect(screen.getByRole('textbox', { name: 'Edit todo' })).toHaveFocus();
		// Letters typed into a field are text, not shortcuts.
		await user.keyboard('jx{Escape}');
		expect(byText('First')?.status).toBe('Completed');
		await user.keyboard('{Delete}');
		expect(byText('First')?.deletedAt).not.toBeNull();
		await waitFor(() => { expect(screen.getByRole('checkbox', { name: 'Second' })).toHaveFocus(); });
	});

	it('lists them all with ?', async () => {
		const user = userEvent.setup();
		render(<App />);
		const more = screen.getByRole('button', { name: /more shortcuts/ });
		expect(more).toHaveAttribute('aria-expanded', 'false');
		await user.keyboard('?');
		expect(screen.getByRole('button', { name: /fewer shortcuts/ })).toHaveAttribute('aria-expanded', 'true');
		expect(screen.getByText('On the task that has focus:')).toBeInTheDocument();
		expect(screen.getByText('skip a repeating task')).toBeInTheDocument();
	});
});

describe('the app icon badge', () => {
	it('shows how many tasks are due, and clears when none are', async () => {
		const user = userEvent.setup();
		const setAppBadge = vi.fn(() => Promise.resolve());
		const clearAppBadge = vi.fn(() => Promise.resolve());
		Object.assign(navigator, { setAppBadge, clearAppBadge });
		try {
			seed([todo('Due', { due: TODAY }), todo('Later', { due: TODAY, start: addInterval(TODAY, 'daily') })]);
			render(<App />);
			expect(setAppBadge).toHaveBeenLastCalledWith(1);
			await user.click(screen.getByRole('checkbox', { name: 'Due' }));
			expect(clearAppBadge).toHaveBeenCalled();
		} finally {
			Reflect.deleteProperty(navigator, 'setAppBadge');
			Reflect.deleteProperty(navigator, 'clearAppBadge');
		}
	});
});
