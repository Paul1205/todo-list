import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { App } from './App';
import { todayISO, addInterval } from './dates';
import { STORAGE_KEY } from './todos';
import { SORT_KEY } from './use-sort';
import { REMINDED_KEY, REMINDERS_KEY } from './reminders';
import { BACKUP_FORMAT } from './backup';

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const seed = (todos: unknown[]) => { localStorage.setItem(STORAGE_KEY, JSON.stringify(todos)); };
const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Record<string, unknown>[];
const visibleTexts = () => screen.queryAllByRole('listitem').map((li) => li.querySelector('.TodoText')?.textContent);
function itemFor(text: string): HTMLElement {
	const item = screen.getByText(text).closest('li');
	if (!item) throw new Error(`No list item for "${text}"`);
	return item;
}
function editForm(): HTMLElement {
	const form = screen.getByLabelText('Edit todo').closest('form');
	if (!form) throw new Error('No edit form');
	return form;
}
async function openPanel(user: UserEvent) {
	await user.click(screen.getByRole('button', { name: /^(Backup and reminders|Sync and backup)/ }));
}

describe('tags and notes', () => {
	it('turns #words in a new todo into tags', async () => {
		const user = userEvent.setup();
		render(<App />);
		await user.type(screen.getByLabelText('New todo'), 'Buy milk #errands #Home{Enter}');

		expect(visibleTexts()).toEqual(['Buy milk']);
		expect(within(itemFor('Buy milk')).getByText('#errands')).toBeInTheDocument();
		expect(within(itemFor('Buy milk')).getByRole('checkbox')).toHaveAccessibleDescription('Tagged errands, home');
		expect(saved()[0]).toMatchObject({ text: 'Buy milk', tags: ['errands', 'home'] });
	});

	it('edits notes, tags and repeat, and shows them', async () => {
		const user = userEvent.setup();
		seed([{ id: '1', text: 'Report', status: 'Active' }]);
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Edit "Report"' }));
		await user.type(screen.getByLabelText('Notes'), '  Q4 numbers  ');
		await user.type(screen.getByLabelText('Tags'), '#Work, urgent');
		const editor = within(editForm());
		await user.selectOptions(editor.getByLabelText('Repeat'), 'monthly');
		await user.click(screen.getByRole('button', { name: 'Save' }));

		const row = itemFor('Report');
		expect(within(row).getByText('Q4 numbers')).toBeInTheDocument();
		expect(within(row).getByText('Monthly')).toBeInTheDocument();
		expect(within(row).getByRole('checkbox')).toHaveAccessibleDescription('Repeats monthly, Tagged work, urgent Q4 numbers');
		expect(saved()[0]).toEqual({ id: '1', text: 'Report', status: 'Active', notes: 'Q4 numbers', tags: ['work', 'urgent'], repeat: 'monthly' });
	});

	it('sets every N weeks, weekdays only and after done in the pickers', async () => {
		const user = userEvent.setup();
		seed([{ id: '1', text: 'Bins', status: 'Active' }, { id: '2', text: 'Standup', status: 'Active' }]);
		render(<App />);

		await user.click(screen.getByRole('button', { name: 'Edit "Bins"' }));
		let editor = within(editForm());
		await user.selectOptions(editor.getByLabelText('Repeat'), 'weekly');
		const every = editor.getByRole('spinbutton', { name: 'Every' });
		expect(every).toHaveAccessibleDescription('week');
		await user.clear(every);
		await user.type(every, '2');
		expect(every).toHaveAccessibleDescription('weeks');
		await user.click(editor.getByRole('checkbox', { name: 'After done' }));
		await user.click(screen.getByRole('button', { name: 'Save' }));
		expect(within(itemFor('Bins')).getByText('Every 2 weeks after done')).toBeInTheDocument();
		expect(saved()[0]).toEqual({ id: '1', text: 'Bins', status: 'Active', repeat: 'weekly', every: 2, afterDone: true });

		await user.click(screen.getByRole('button', { name: 'Edit "Standup"' }));
		editor = within(editForm());
		await user.selectOptions(editor.getByLabelText('Repeat'), 'weekdays');
		// Weekdays are every day by definition: no "every" box.
		expect(editor.queryByRole('spinbutton', { name: 'Every' })).toBeNull();
		await user.click(screen.getByRole('button', { name: 'Save' }));
		expect(within(itemFor('Standup')).getByRole('checkbox')).toHaveAccessibleDescription('Repeats every weekday');
		expect(saved()[1]).toEqual({ id: '2', text: 'Standup', status: 'Active', repeat: 'daily', weekdaysOnly: true });

		// Back to no repeat drops the details.
		await user.click(screen.getByRole('button', { name: 'Edit "Bins"' }));
		await user.selectOptions(within(editForm()).getByLabelText('Repeat'), 'none');
		await user.click(screen.getByRole('button', { name: 'Save' }));
		expect(saved()[0]).toEqual({ id: '1', text: 'Bins', status: 'Active' });
	});

	it('filters by tag, and drops the filter when its last todo loses the tag', async () => {
		const user = userEvent.setup();
		seed([
			{ id: '1', text: 'Report', status: 'Active', tags: ['work'] },
			{ id: '2', text: 'Groceries', status: 'Active', tags: ['home'] },
			{ id: '3', text: 'Untagged', status: 'Active' },
		]);
		render(<App />);
		await user.selectOptions(screen.getByLabelText('Tag'), 'home');
		expect(visibleTexts()).toEqual(['Groceries']);

		await user.click(screen.getByRole('button', { name: 'Delete "Groceries"' }));
		expect(screen.getByLabelText('Tag')).toHaveValue('');
		expect(visibleTexts()).toEqual(['Report', 'Untagged']);
	});

	it('has no tag picker until some todo has a tag', () => {
		seed([{ id: '1', text: 'A', status: 'Active' }]);
		render(<App />);
		expect(screen.queryByLabelText('Tag')).not.toBeInTheDocument();
	});
});

describe('sorting', () => {
	const list = [
		{ id: '1', text: 'No date', status: 'Active' },
		{ id: '2', text: 'Later', status: 'Active', due: '2099-01-02', priority: 'high' },
		{ id: '3', text: 'Sooner', status: 'Active', due: '2099-01-01' },
	];

	it('sorts the view only, remembers the choice, and turns reordering off', async () => {
		const user = userEvent.setup();
		seed(list);
		render(<App />);
		await user.selectOptions(screen.getByLabelText('Sort by'), 'due');

		expect(visibleTexts()).toEqual(['Sooner', 'Later', 'No date']);
		expect(screen.queryByRole('button', { name: /^Reorder/ })).not.toBeInTheDocument();
		// Alt+Arrow does nothing while sorted.
		within(itemFor('Later')).getByRole('checkbox').focus();
		await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
		expect(saved().map((todo) => todo.text)).toEqual(['No date', 'Later', 'Sooner']);
		expect(localStorage.getItem(SORT_KEY)).toBe('due');

		cleanup();
		render(<App />);
		expect(visibleTexts()).toEqual(['Sooner', 'Later', 'No date']);
		await user.selectOptions(screen.getByLabelText('Sort by'), 'manual');
		expect(visibleTexts()).toEqual(['No date', 'Later', 'Sooner']);
		expect(localStorage.getItem(SORT_KEY)).toBeNull();
		expect(screen.getByRole('button', { name: 'Reorder "Later"' })).toBeInTheDocument();
	});
});

describe('repeating todos', () => {
	it('checking off moves it to the next date, and Undo moves it back', async () => {
		const user = userEvent.setup();
		const today = todayISO();
		seed([{ id: '1', text: 'Water plants', status: 'Active', due: today, repeat: 'weekly' }]);
		render(<App />);

		await user.click(within(itemFor('Water plants')).getByRole('checkbox'));
		const next = addInterval(today, 'weekly');
		expect(saved()[0]).toMatchObject({ status: 'Active', due: next });
		expect(within(itemFor('Water plants')).getByRole('checkbox')).not.toBeChecked();
		expect(screen.getByText(/"Water plants" next due/)).toBeInTheDocument();
		expect(screen.getByText('0 completed')).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Undo' }));
		expect(saved()[0]).toMatchObject({ due: today });
		expect(screen.getByText('Todo moved back.')).toBeInTheDocument();
	});
});

describe('backup', () => {
	it('exports the list as a JSON file', async () => {
		const user = userEvent.setup();
		seed([{ id: '1', text: 'A', status: 'Active', tags: ['x'] }]);
		let blob: Blob | null = null;
		URL.createObjectURL = vi.fn((value: Blob) => { blob = value; return 'blob:test'; });
		URL.revokeObjectURL = vi.fn();
		const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
			expect(this.download).toBe(`todo-list-${todayISO()}.json`);
		});
		render(<App />);
		await openPanel(user);
		await user.click(screen.getByRole('button', { name: 'Export backup' }));

		expect(click).toHaveBeenCalledOnce();
		const file = JSON.parse(await (blob as unknown as Blob).text()) as { format: string; todos: unknown[] };
		expect(file.format).toBe(BACKUP_FORMAT);
		expect(file.todos).toEqual([{ id: '1', text: 'A', status: 'Active', tags: ['x'] }]);
		expect(screen.getByText('Exported 1 todo.')).toBeInTheDocument();
	});

	it('imports a backup in place of the list, with Undo', async () => {
		const user = userEvent.setup();
		seed([{ id: 'old', text: 'Old', status: 'Active' }]);
		render(<App />);
		await openPanel(user);
		const backup = JSON.stringify({ format: BACKUP_FORMAT, version: 1, todos: [{ id: 'n1', text: 'New 1', status: 'Active' }, { id: 'n2', text: 'New 2', status: 'Completed' }, { bad: 1 }] });
		await user.upload(screen.getByLabelText('Backup file'), new File([backup], 'b.json', { type: 'application/json' }));

		expect(await screen.findByText('Imported 2 todos (1 unreadable skipped)')).toBeInTheDocument();
		expect(visibleTexts()).toEqual(['New 1', 'New 2']);
		expect(saved().map((todo) => todo.id)).toEqual(['n1', 'n2']);

		await user.click(screen.getByRole('button', { name: 'Undo' }));
		expect(visibleTexts()).toEqual(['Old']);
	});

	it('shows why a file could not be imported, and changes nothing', async () => {
		const user = userEvent.setup();
		seed([{ id: 'old', text: 'Old', status: 'Active' }]);
		render(<App />);
		await openPanel(user);
		await user.upload(screen.getByLabelText('Backup file'), new File(['{"hello":1}'], 'x.json', { type: 'application/json' }));

		expect(await screen.findByRole('alert')).toHaveTextContent('That file is not a to-do list backup.');
		expect(visibleTexts()).toEqual(['Old']);
	});

	it('asks the browser to keep the data once there is some, and says whether it agreed', async () => {
		const user = userEvent.setup();
		const persist = vi.fn(() => Promise.resolve(true));
		vi.stubGlobal('navigator', Object.defineProperties(Object.create(navigator) as Navigator, {
			storage: { value: { persisted: vi.fn(() => Promise.resolve(false)), persist } },
			// Read by the install section: the copy's own getters would throw.
			userAgent: { value: navigator.userAgent },
			maxTouchPoints: { value: 0 },
		}));
		render(<App />);
		await openPanel(user);
		expect(persist).not.toHaveBeenCalled();

		await user.type(screen.getByLabelText('New todo'), 'Keep me{Enter}');
		await waitFor(() => { expect(persist).toHaveBeenCalledOnce(); });
		expect(await screen.findByText(/it has agreed not to clear them/)).toBeInTheDocument();
	});
});

describe('reminders', () => {
	function stubNotification(permission: NotificationPermission, answer: NotificationPermission = permission) {
		const shown: { title: string; options?: NotificationOptions }[] = [];
		const Fake = vi.fn(function (this: unknown, title: string, options?: NotificationOptions) { shown.push({ title, ...(options ? { options } : {}) }); });
		Object.assign(Fake, { permission, requestPermission: vi.fn(() => Promise.resolve(answer)) });
		vi.stubGlobal('Notification', Fake);
		return shown;
	}

	it('asks for permission when turned on, then reminds once a day', async () => {
		const user = userEvent.setup();
		const shown = stubNotification('default', 'granted');
		seed([{ id: '1', text: 'Pay rent', status: 'Active', due: todayISO() }]);
		render(<App />);
		await openPanel(user);
		await user.click(screen.getByRole('checkbox', { name: 'Remind me about due tasks' }));

		await waitFor(() => { expect(shown).toHaveLength(1); });
		expect(shown[0]).toMatchObject({ title: '1 task due today', options: { body: 'Pay rent' } });
		expect(localStorage.getItem(REMINDERS_KEY)).toBe('on');
		expect(localStorage.getItem(REMINDED_KEY)).toBe(todayISO());

		// Reopening the app the same day does not remind again.
		cleanup();
		render(<App />);
		await act(() => Promise.resolve());
		expect(shown).toHaveLength(1);
	});

	it('stays off, and says how to fix it, when notifications are blocked', async () => {
		const user = userEvent.setup();
		stubNotification('denied');
		render(<App />);
		await openPanel(user);
		const toggle = screen.getByRole('checkbox', { name: 'Remind me about due tasks' });
		await user.click(toggle);
		expect(toggle).not.toBeChecked();
		expect(toggle).toHaveAccessibleDescription(/blocked for this site/);
		expect(localStorage.getItem(REMINDERS_KEY)).toBeNull();
	});

	it('is disabled where the browser has no notifications', async () => {
		const user = userEvent.setup();
		vi.stubGlobal('Notification', undefined);
		render(<App />);
		await openPanel(user);
		expect(screen.getByRole('checkbox', { name: 'Remind me about due tasks' })).toBeDisabled();
	});
});

