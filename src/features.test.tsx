import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { App } from './App';
import { UNDO_TIMEOUT_MS } from './board';
import { describeDue, todayISO } from './dates';
import { EMPTY_FIELDS, STORAGE_KEY, todosReducer, type Todo } from './todos';

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

function composer(): HTMLElement {
	const form = screen.getByLabelText('New todo').closest('form');
	if (!form) throw new Error('No new-todo form');
	return form;
}

async function addTodo(user: UserEvent, text: string) {
	await user.type(screen.getByLabelText('New todo'), `${text}{Enter}`);
}

function itemFor(text: string): HTMLElement {
	const item = screen.getByText(text).closest('li');
	if (!item) throw new Error(`No list item for "${text}"`);
	return item;
}

const visibleTexts = () => screen.queryAllByRole('listitem').map((li) => li.querySelector('.TodoText')?.textContent);

function saved(): unknown {
	return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
}

function seed(todos: unknown[]) {
	localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
}

describe('priorities and due dates', () => {
	it('adds a todo with a priority and due date, shows them, and saves them', async () => {
		const user = userEvent.setup();
		render(<App />);
		const form = within(composer());
		await user.selectOptions(form.getByLabelText('Priority'), 'high');
		fireEvent.change(form.getByLabelText('Due date'), { target: { value: todayISO() } });
		await addTodo(user, 'Ship it');

		const row = within(itemFor('Ship it'));
		expect(row.getByText('High')).toBeInTheDocument();
		expect(row.getByText('Today')).toBeInTheDocument();
		// The checkbox is named by the text alone and described by the chips.
		expect(row.getByRole('checkbox', { name: 'Ship it' })).toHaveAccessibleDescription('High priority, Due Today');
		expect(saved()).toEqual([expect.objectContaining({ text: 'Ship it', priority: 'high', due: todayISO() })]);

		// The composer resets for the next todo.
		expect(form.getByLabelText('Priority')).toHaveValue('none');
		expect(form.getByLabelText('Due date')).toHaveValue('');
	});

	it('marks overdue todos, but not once they are completed', () => {
		seed([
			{ id: '1', text: 'Late', status: 'Active', due: '2001-01-01' },
			{ id: '2', text: 'Late but done', status: 'Completed', due: '2001-01-01' },
		]);
		render(<App />);
		expect(within(itemFor('Late')).getByRole('checkbox')).toHaveAccessibleDescription(/^Overdue, due/);
		expect(within(itemFor('Late but done')).getByRole('checkbox')).toHaveAccessibleDescription(/^Due/);
	});

	it('edits the priority and due date, and can remove them', async () => {
		const user = userEvent.setup();
		seed([{ id: '1', text: 'Task', status: 'Active', priority: 'low', due: '2030-05-01' }]);
		render(<App />);

		await user.click(screen.getByRole('button', { name: 'Edit "Task"' }));
		const row = within(screen.getByRole('listitem'));
		expect(row.getByLabelText('Priority')).toHaveValue('low');
		expect(row.getByLabelText('Due date')).toHaveValue('2030-05-01');
		await user.selectOptions(row.getByLabelText('Priority'), 'medium');
		fireEvent.change(row.getByLabelText('Due date'), { target: { value: '' } });
		await user.click(row.getByRole('button', { name: 'Save' }));

		expect(within(itemFor('Task')).getByText('Medium')).toBeInTheDocument();
		expect(saved()).toEqual([{ id: '1', text: 'Task', status: 'Active', priority: 'medium' }]);
	});

	it('loads lists saved before priorities existed and saves them back unchanged', () => {
		const old = [{ id: '1', text: 'Old', status: 'Active' }];
		seed(old);
		render(<App />);
		expect(screen.getByRole('checkbox', { name: 'Old' })).not.toHaveAttribute('aria-describedby');
		expect(saved()).toEqual(old);
	});

	it('ignores an invalid priority or due date', () => {
		seed([{ id: '1', text: 'Odd', status: 'Active', priority: 'urgent', due: 'tomorrow' }]);
		render(<App />);
		expect(screen.getByText('Odd')).toBeInTheDocument();
		expect(saved()).toEqual([{ id: '1', text: 'Odd', status: 'Active' }]);
	});
});

describe('day change', () => {
	it('relabels due dates and the header at midnight without a reload', () => {
		vi.useFakeTimers({ now: new Date(2026, 11, 14, 23, 59, 50), toFake: ['setTimeout', 'clearTimeout', 'Date'] });
		seed([{ id: '1', text: 'Pay rent', status: 'Active', due: '2026-12-14' }]);
		render(<App />);
		expect(within(itemFor('Pay rent')).getByText('Today')).toBeInTheDocument();
		expect(screen.getByText(/December 14/)).toBeInTheDocument();

		act(() => { vi.advanceTimersByTime(20_000); });

		expect(within(itemFor('Pay rent')).getByText('Yesterday')).toBeInTheDocument();
		expect(within(itemFor('Pay rent')).getByText('Overdue, due Yesterday')).toBeInTheDocument();
		expect(screen.getByText(/December 15/)).toBeInTheDocument();
	});
});

describe('describeDue', () => {
	const now = new Date(2026, 11, 11, 23, 30); // late evening, to catch UTC off-by-one bugs

	it.each([
		['2026-12-10', 'Yesterday', 'overdue'],
		['2026-12-01', 'Dec 1', 'overdue'],
		['2026-12-11', 'Today', 'today'],
		['2026-12-12', 'Tomorrow', 'soon'],
		['2026-12-25', 'Dec 25', 'later'],
		['2027-01-05', 'Jan 5, 2027', 'later'],
	])('%s → %s (%s)', (iso, label, tone) => {
		expect(describeDue(iso, now)).toEqual({ label, tone });
	});

	it('names the weekday within the coming week', () => {
		expect(describeDue('2026-12-15', now)).toEqual({ label: 'Tuesday', tone: 'soon' });
	});

	it('uses the local date for today', () => {
		expect(todayISO(now)).toBe('2026-12-11');
	});
});

describe('search', () => {
	it('filters by text, case-insensitively, together with the status filter', async () => {
		const user = userEvent.setup();
		seed([
			{ id: '1', text: 'Buy milk', status: 'Active' },
			{ id: '2', text: 'Buy bread', status: 'Completed' },
			{ id: '3', text: 'Walk dog', status: 'Active' },
		]);
		render(<App />);

		await user.type(screen.getByLabelText('Search todos'), 'BUY');
		expect(visibleTexts()).toEqual(['Buy milk', 'Buy bread']);

		await user.click(screen.getByRole('button', { name: 'Active' }));
		expect(visibleTexts()).toEqual(['Buy milk']);

		await user.type(screen.getByLabelText('Search todos'), 'xyz');
		expect(screen.getByText('No active todos match "BUYxyz".')).toBeInTheDocument();
		// Counts always cover every todo.
		expect(screen.getByText('2 active')).toBeInTheDocument();
	});

	it('clears with Escape or the clear button', async () => {
		const user = userEvent.setup();
		seed([{ id: '1', text: 'A', status: 'Active' }, { id: '2', text: 'B', status: 'Active' }]);
		render(<App />);
		const search = screen.getByLabelText('Search todos');

		await user.type(search, 'a');
		expect(visibleTexts()).toEqual(['A']);
		await user.keyboard('{Escape}');
		expect(search).toHaveValue('');
		expect(visibleTexts()).toEqual(['A', 'B']);

		await user.type(search, 'b');
		await user.click(screen.getByRole('button', { name: 'Clear search' }));
		expect(search).toHaveValue('');
		expect(screen.queryByRole('button', { name: 'Clear search' })).not.toBeInTheDocument();
	});
});

describe('reordering', () => {
	const abc = () => {
		seed([
			{ id: 'a', text: 'A', status: 'Active' },
			{ id: 'b', text: 'B', status: 'Completed' },
			{ id: 'c', text: 'C', status: 'Active' },
		]);
	};
	const savedOrder = () => (saved() as Todo[]).map((todo) => todo.text);

	it('moves a todo with the arrow keys on its handle, keeping focus and announcing the move', async () => {
		const user = userEvent.setup();
		abc();
		render(<App />);

		screen.getByRole('button', { name: 'Reorder "A"' }).focus();
		await user.keyboard('{ArrowDown}');
		expect(visibleTexts()).toEqual(['B', 'A', 'C']);
		expect(savedOrder()).toEqual(['B', 'A', 'C']);
		expect(screen.getByRole('button', { name: 'Reorder "A"' })).toHaveFocus();
		expect(screen.getByText('Moved "A" to position 2 of 3.')).toBeInTheDocument();

		await user.keyboard('{ArrowDown}{ArrowDown}'); // the second press is at the end: no-op
		expect(visibleTexts()).toEqual(['B', 'C', 'A']);

		await user.keyboard('{ArrowUp}');
		expect(visibleTexts()).toEqual(['B', 'A', 'C']);
	});

	it('moves with Alt+Arrow from anywhere in the row', async () => {
		const user = userEvent.setup();
		abc();
		render(<App />);
		within(itemFor('C')).getByRole('checkbox').focus();
		await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
		expect(visibleTexts()).toEqual(['A', 'C', 'B']);
	});

	it('moves past todos hidden by a filter', async () => {
		const user = userEvent.setup();
		abc();
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Active' }));
		expect(visibleTexts()).toEqual(['A', 'C']);

		screen.getByRole('button', { name: 'Reorder "C"' }).focus();
		await user.keyboard('{ArrowUp}');
		expect(savedOrder()).toEqual(['C', 'A', 'B']);
	});

	it('moves a todo by dragging its handle', () => {
		abc();
		render(<App />);
		// jsdom has no layout: give each 50px row a position.
		screen.getAllByRole('listitem').forEach((row, index) => {
			vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, index * 50, 400, 50));
		});
		const handle = screen.getByRole('button', { name: 'Reorder "A"' });
		handle.setPointerCapture = vi.fn();
		handle.releasePointerCapture = vi.fn();

		fireEvent.pointerDown(handle, { button: 0, clientY: 25, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientY: 90, pointerId: 1 });
		expect(itemFor('A')).toHaveClass('isDragging');
		expect(itemFor('A').style.transform).toBe('translateY(65px)');
		expect(itemFor('B').style.transform).toBe('translateY(-50px)');
		fireEvent.pointerUp(handle, { clientY: 90, pointerId: 1 });

		expect(visibleTexts()).toEqual(['B', 'A', 'C']);
		expect(itemFor('A')).not.toHaveClass('isDragging');
		expect(itemFor('A').style.transform).toBe('');
	});

	it('cancels a drag when another tab changes the list mid-drag', () => {
		abc();
		render(<App />);
		screen.getAllByRole('listitem').forEach((row, index) => {
			vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, index * 50, 400, 50));
		});
		const handle = screen.getByRole('button', { name: 'Reorder "A"' });
		handle.setPointerCapture = vi.fn();
		handle.releasePointerCapture = vi.fn();
		fireEvent.pointerDown(handle, { button: 0, clientY: 25, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientY: 90, pointerId: 1 });

		// Another tab inserts a todo at the top while A is held over B's slot.
		const newValue = JSON.stringify([
			{ id: 'x', text: 'X', status: 'Active' },
			...(saved() as Todo[]),
		]);
		localStorage.setItem(STORAGE_KEY, newValue);
		act(() => {
			window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue, storageArea: localStorage }));
		});
		fireEvent.pointerUp(handle, { clientY: 90, pointerId: 1 });

		expect(visibleTexts()).toEqual(['X', 'A', 'B', 'C']);
		expect(itemFor('A')).not.toHaveClass('isDragging');
		expect(screen.getByText('Reorder cancelled because the list changed.')).toBeInTheDocument();
	});

	it('does not move when a drag is cancelled', () => {
		abc();
		render(<App />);
		const handle = screen.getByRole('button', { name: 'Reorder "A"' });
		handle.setPointerCapture = vi.fn();
		fireEvent.pointerDown(handle, { button: 0, clientY: 0, pointerId: 1 });
		fireEvent.pointerMove(handle, { clientY: 500, pointerId: 1 });
		fireEvent.pointerCancel(handle, { pointerId: 1 });
		expect(visibleTexts()).toEqual(['A', 'B', 'C']);
	});

	it('reducer: move puts the todo where the target was', () => {
		const list = ['a', 'b', 'c', 'd'].map((id): Todo => ({ id, text: id, status: 'Active', ...EMPTY_FIELDS, completedAt: null, history: [], deletedAt: null, isEditable: false }));
		const ids = (todos: Todo[]) => todos.map((todo) => todo.id).join('');
		expect(ids(todosReducer(list, { type: 'move', id: 'a', targetId: 'c' }))).toBe('bcad');
		expect(ids(todosReducer(list, { type: 'move', id: 'd', targetId: 'b' }))).toBe('adbc');
		expect(todosReducer(list, { type: 'move', id: 'a', targetId: 'missing' })).toBe(list);
	});
});

describe('undo', () => {
	it('restores a deleted todo in its old place and focuses it', async () => {
		const user = userEvent.setup();
		seed([{ id: '1', text: 'A', status: 'Active' }, { id: '2', text: 'B', status: 'Active' }, { id: '3', text: 'C', status: 'Active' }]);
		render(<App />);

		await user.click(screen.getByRole('button', { name: 'Delete "B"' }));
		expect(screen.getByText('Deleted "B"')).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Undo' }));

		expect(visibleTexts()).toEqual(['A', 'B', 'C']);
		expect(within(itemFor('B')).getByRole('checkbox')).toHaveFocus();
		expect(screen.queryByText('Deleted "B"')).not.toBeInTheDocument();
		expect((saved() as Todo[]).map((todo) => todo.text)).toEqual(['A', 'B', 'C']);
	});

	it('restores todos removed by Clear completed with Ctrl+Z', async () => {
		const user = userEvent.setup();
		seed([
			{ id: '1', text: 'Done 1', status: 'Completed', priority: 'high' },
			{ id: '2', text: 'Keep', status: 'Active' },
			{ id: '3', text: 'Done 2', status: 'Completed' },
		]);
		render(<App />);

		await user.click(screen.getByRole('button', { name: 'Clear completed' }));
		expect(screen.getByText('Cleared 2 completed todos')).toBeInTheDocument();
		await user.click(document.body);
		await user.keyboard('{Control>}z{/Control}');

		expect(visibleTexts()).toEqual(['Done 1', 'Keep', 'Done 2']);
		expect(within(itemFor('Done 1')).getByText('High')).toBeInTheDocument();
		expect(screen.getByText('2 todos restored.')).toBeInTheDocument();
	});

	it('undoes with Ctrl+Z straight after a delete, while focus is on the next row', async () => {
		const user = userEvent.setup();
		seed([{ id: '1', text: 'A', status: 'Active' }, { id: '2', text: 'B', status: 'Active' }]);
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Delete "A"' }));
		// Delete moves focus to the neighbouring row's checkbox, which is not a text field.
		expect(within(itemFor('B')).getByRole('checkbox')).toHaveFocus();
		await user.keyboard('{Control>}z{/Control}');
		expect(visibleTexts()).toEqual(['A', 'B']);
	});

	it('undoes with Ctrl+Z on a non-Latin keyboard layout', () => {
		seed([{ id: '1', text: 'A', status: 'Active' }]);
		render(<App />);
		fireEvent.click(screen.getByRole('button', { name: 'Delete "A"' }));
		// A Russian layout reports the key under Z as "я"; the physical key code is still KeyZ.
		fireEvent.keyDown(document.body, { key: 'я', code: 'KeyZ', ctrlKey: true });
		expect(visibleTexts()).toEqual(['A']);
	});

	it('does not hijack Ctrl+Z while typing', async () => {
		const user = userEvent.setup();
		seed([{ id: '1', text: 'A', status: 'Active' }]);
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Delete "A"' }));
		await user.click(screen.getByLabelText('New todo'));
		await user.keyboard('{Control>}z{/Control}');
		expect(screen.queryAllByRole('listitem')).toHaveLength(0);
	});

	it('can be dismissed, and expires', async () => {
		const user = userEvent.setup();
		seed([{ id: '1', text: 'A', status: 'Active' }, { id: '2', text: 'B', status: 'Active' }]);
		render(<App />);

		await user.click(screen.getByRole('button', { name: 'Delete "A"' }));
		await user.click(screen.getByRole('button', { name: 'Dismiss' }));
		expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();

		vi.useFakeTimers();
		fireEvent.click(screen.getByRole('button', { name: 'Delete "B"' }));
		expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
		act(() => { vi.advanceTimersByTime(UNDO_TIMEOUT_MS); });
		expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
	});
});

describe('keyboard shortcuts', () => {
	it('N focuses the new-todo input and / focuses search, but not while typing', async () => {
		const user = userEvent.setup();
		render(<App />);

		await user.keyboard('/');
		expect(screen.getByLabelText('Search todos')).toHaveFocus();
		expect(screen.getByLabelText('Search todos')).toHaveValue(''); // the shortcut key is not typed

		await user.click(document.body);
		await user.keyboard('n');
		expect(screen.getByLabelText('New todo')).toHaveFocus();
		expect(screen.getByLabelText('New todo')).toHaveValue('');

		await user.keyboard('n/');
		expect(screen.getByLabelText('New todo')).toHaveValue('n/');
	});
});
