import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { App } from './App';
import { addInterval, todayISO } from './dates';
import { STORAGE_KEY, todosReducer, type Todo, EMPTY_FIELDS } from './todos';

const TODAY = todayISO();
const day = (offset: number) => {
	let iso = TODAY;
	if (offset > 0) for (let i = 0; i < offset; i++) iso = addInterval(iso, 'daily');
	else {
		const date = new Date();
		date.setDate(date.getDate() + offset);
		iso = todayISO(date);
	}
	return iso;
};

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	cleanup();
});

function seed(todos: unknown[]) {
	localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
}

const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as { id: string; text: string; due?: string; priority?: string; repeat?: string; tags?: string[] }[];
const visibleTexts = () => screen.queryAllByRole('listitem').map((li) => li.querySelector('.TodoText')?.textContent);

function itemFor(text: string): HTMLElement {
	const item = screen.getByText(text).closest('li');
	if (!item) throw new Error(`No list item for "${text}"`);
	return item;
}

/** What the new todo's text was read as, as shown under it. */
const chips = () => Array.from(document.querySelectorAll('.QuickChip')).map((chip) => chip.textContent.replace('×', ''));

async function add(user: UserEvent, text: string) {
	await user.type(screen.getByLabelText('New todo'), text);
}

const LIST = [
	{ id: 'later', text: 'Later', status: 'Active', due: day(3) },
	{ id: 'today', text: 'Today task', status: 'Active', due: TODAY },
	{ id: 'old', text: 'Old task', status: 'Active', due: day(-2) },
	{ id: 'done', text: 'Done task', status: 'Completed', due: day(-1) },
	{ id: 'none', text: 'No date', status: 'Active' },
];

describe('the Today view', () => {
	it('shows active todos due today or earlier, overdue first, and counts them on the button', async () => {
		const user = userEvent.setup();
		seed(LIST);
		render(<App />);
		const button = screen.getByRole('button', { name: /^Today/ });
		expect(button).toHaveTextContent('Today2');
		await user.click(button);
		expect(visibleTexts()).toEqual(['Old task', 'Today task']);
		expect(screen.getByText('1 overdue')).toBeInTheDocument();
	});

	it('says when nothing is due', async () => {
		const user = userEvent.setup();
		seed([{ id: 'none', text: 'No date', status: 'Active' }]);
		render(<App />);
		expect(screen.getByRole('button', { name: 'Today' })).toHaveTextContent(/^Today$/);
		await user.click(screen.getByRole('button', { name: 'Today' }));
		expect(screen.getByText('Nothing due today.')).toBeInTheDocument();
	});

	it('moves every overdue todo to today, with Undo', async () => {
		const user = userEvent.setup();
		seed([...LIST, { id: 'older', text: 'Older task', status: 'Active', due: day(-5) }]);
		render(<App />);
		await user.click(screen.getByRole('button', { name: /^Today/ }));
		await user.click(screen.getByRole('button', { name: 'Move all to today' }));
		expect(saved().filter((todo) => todo.due === TODAY).map((todo) => todo.id).sort()).toEqual(['old', 'older', 'today']);
		expect(screen.queryByText(/overdue/)).not.toBeInTheDocument();
		expect(screen.getByText('Moved 2 todos to today.')).toHaveAttribute('role', 'status');

		await user.click(screen.getByRole('button', { name: 'Undo' }));
		expect(saved().find((todo) => todo.id === 'old')?.due).toBe(day(-2));
		expect(saved().find((todo) => todo.id === 'older')?.due).toBe(day(-5));
	});
});

describe('overdue rows', () => {
	it('move to today or tomorrow from the row, and only overdue active rows offer it', async () => {
		const user = userEvent.setup();
		seed(LIST);
		render(<App />);
		expect(within(itemFor('Today task')).queryByRole('button', { name: /to today/ })).not.toBeInTheDocument();
		expect(within(itemFor('Done task')).queryByRole('button', { name: /to today/ })).not.toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Move "Old task" to tomorrow' }));
		expect(saved().find((todo) => todo.id === 'old')?.due).toBe(day(1));
		expect(within(itemFor('Old task')).getByRole('checkbox')).toHaveFocus();
		await user.click(screen.getByRole('button', { name: 'Undo' }));
		expect(saved().find((todo) => todo.id === 'old')?.due).toBe(day(-2));

		await user.click(screen.getByRole('button', { name: 'Move "Old task" to today' }));
		expect(saved().find((todo) => todo.id === 'old')?.due).toBe(TODAY);
	});

	it('reschedule leaves other todos and fields alone', () => {
		const todo = (id: string, due: string | null): Todo => ({ id, text: id, status: 'Active', isEditable: false, ...EMPTY_FIELDS, completedAt: null, history: [], deletedAt: null, due });
		const list = [todo('a', '2026-01-01'), todo('b', null)];
		const next = todosReducer(list, { type: 'reschedule', dues: { a: '2026-02-02', missing: '2026-03-03' } });
		expect(next.map((t) => t.due)).toEqual(['2026-02-02', null]);
		expect(next[1]).toBe(list[1]);
		expect(todosReducer(next, { type: 'reschedule', dues: { a: null } })[0]?.due).toBeNull();
	});
});

describe('typing dates, priority and repeat in the new todo', () => {
	it('shows what it understood, and adds the todo with it', async () => {
		const user = userEvent.setup();
		render(<App />);
		await add(user, 'Pay rent tomorrow !high every month #home');
		expect(chips()).toEqual(['Due Tomorrow', 'High priority', 'Monthly']);
		await user.keyboard('{Enter}');
		expect(saved()).toEqual([
			expect.objectContaining({ text: 'Pay rent', due: day(1), priority: 'high', repeat: 'monthly', tags: ['home'] }),
		]);
		expect(chips()).toEqual([]);
	});

	it('keeps the words as text when a finding is dismissed', async () => {
		const user = userEvent.setup();
		render(<App />);
		await add(user, 'Daily standup notes');
		await user.click(screen.getByRole('button', { name: 'Keep "Daily" as text, not as the repeat' }));
		expect(chips()).toEqual([]);
		await user.click(screen.getByRole('button', { name: 'Add' }));
		expect(saved()).toEqual([{ id: expect.any(String) as string, text: 'Daily standup notes', status: 'Active' }]);
	});

	it('lets the typed date win over the date picker', async () => {
		const user = userEvent.setup();
		render(<App />);
		const form = screen.getByLabelText('New todo').closest('form') as HTMLElement;
		await user.selectOptions(within(form).getByLabelText('Priority'), 'low');
		await add(user, 'Call Ana today{Enter}');
		expect(saved()).toEqual([expect.objectContaining({ text: 'Call Ana', due: TODAY, priority: 'low' })]);
	});
});

describe('the Upcoming view', () => {
	const WEEK = [
		{ id: 'far', text: 'Next month', status: 'Active', due: day(10) },
		{ id: 'd3b', text: 'Second on day 3', status: 'Active', due: day(3), priority: 'high' },
		{ id: 'd3a', text: 'First on day 3', status: 'Active', due: day(3), time: '08:00' },
		{ id: 'tom', text: 'Tomorrow task', status: 'Active', due: day(1) },
		{ id: 'tod', text: 'Today task', status: 'Active', due: TODAY },
		{ id: 'old', text: 'Old task', status: 'Active', due: day(-2) },
		{ id: 'end', text: 'Last day', status: 'Active', due: day(6) },
		{ id: 'out', text: 'Day after', status: 'Active', due: day(7) },
		{ id: 'done', text: 'Done task', status: 'Completed', due: day(1) },
		{ id: 'none', text: 'No date', status: 'Active' },
	];

	it('groups the coming week by day, overdue first, timed todos first within a day', async () => {
		const user = userEvent.setup();
		seed(WEEK);
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Upcoming' }));

		const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
		expect(headings[0]).toBe('Overdue1, 1 todo');
		expect(headings[1]).toBe('Today1, 1 todo');
		expect(headings[2]).toBe('Tomorrow1, 1 todo');
		expect(headings).toHaveLength(5);
		expect(screen.getByRole('region', { name: /^Tomorrow/ })).toContainElement(itemFor('Tomorrow task'));
		const day3 = screen.getAllByRole('heading', { level: 2 })[3]?.closest('section');
		expect(day3 && within(day3).getAllByRole('listitem').map((li) => li.querySelector('.TodoText')?.textContent)).toEqual(['First on day 3', 'Second on day 3']);
		expect(visibleTexts()).toEqual(['Old task', 'Today task', 'Tomorrow task', 'First on day 3', 'Second on day 3', 'Last day']);
		// No dragging between days.
		expect(screen.queryByRole('button', { name: /^Reorder/ })).toBeNull();
	});

	it('checks off and edits within a day, and says when the week is clear', async () => {
		const user = userEvent.setup();
		seed([{ id: 'tom', text: 'Tomorrow task', status: 'Active', due: day(1) }, { id: 'none', text: 'No date', status: 'Active' }]);
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Upcoming' }));
		await user.click(within(itemFor('Tomorrow task')).getByRole('checkbox'));
		expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0);
		expect(screen.getByText('Nothing due in the next 7 days.')).toBeInTheDocument();
		expect(saved()[0]).toMatchObject({ id: 'tom', status: 'Completed' });
	});
});
