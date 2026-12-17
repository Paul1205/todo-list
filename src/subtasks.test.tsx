import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import { mergeTodos } from './merge';
import { ACTIVE, EMPTY_FIELDS, MAX_SUBTASKS, STORAGE_KEY, cleanSubtasks, parseTodos, toSaved, todosReducer, type Subtask, type Todo } from './todos';

function todo(id: string, overrides: Partial<Todo> = {}): Todo {
	return { id, text: id, status: ACTIVE, isEditable: false, ...EMPTY_FIELDS, completedAt: null, history: [], deletedAt: null, ...overrides };
}
const step = (id: string, done = false, text = id): Subtask => ({ id, text, done });

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	cleanup();
});

describe('subtasks in the model', () => {
	it('save and load, leaving them out of todos that have none', () => {
		const list = [todo('a', { subtasks: [step('s1', true, 'Book hotel'), step('s2')] }), todo('b')];
		const saved = list.map(toSaved);
		expect(saved[0]).toMatchObject({ subtasks: [{ id: 's1', text: 'Book hotel', done: true }, { id: 's2', text: 's2', done: false }] });
		expect(saved[1]).not.toHaveProperty('subtasks');
		expect(parseTodos(JSON.stringify(saved))).toEqual(list);
	});

	it('drop malformed, empty and repeated steps, trim text and cap the count', () => {
		expect(cleanSubtasks([step('a'), { id: 'a', text: 'again', done: false }, { id: 'b', text: '   ', done: true }, 'x', null, { id: 'c', text: ' C ', done: 'yes' }]))
			.toEqual([step('a'), { id: 'c', text: 'C', done: false }]);
		expect(cleanSubtasks(Array.from({ length: MAX_SUBTASKS + 5 }, (_, i) => step(String(i))))).toHaveLength(MAX_SUBTASKS);
	});

	it('tick one step at a time', () => {
		const list = [todo('a', { subtasks: [step('s1'), step('s2')] })];
		const next = todosReducer(list, { type: 'toggleSubtask', id: 'a', subtaskId: 's2' });
		expect(next[0]?.subtasks).toEqual([step('s1'), step('s2', true)]);
	});

	it('start over when a repeating todo is checked off', () => {
		const list = [todo('a', { repeat: 'daily', due: '2026-01-01', subtasks: [step('s1', true), step('s2')] })];
		const next = todosReducer(list, { type: 'toggle', id: 'a', today: '2026-01-01' });
		expect(next[0]?.subtasks).toEqual([step('s1'), step('s2')]);
		expect(next[0]?.due).toBe('2026-01-02');
	});
});

describe('merging subtasks', () => {
	const base = [todo('a', { subtasks: [step('s1'), step('s2')] })];

	it('keeps a step ticked on one device and a step added on the other', () => {
		const mine = [todo('a', { subtasks: [step('s1', true), step('s2')] })];
		const theirs = [todo('a', { subtasks: [step('s1'), step('s2'), step('s3')] })];
		expect(mergeTodos(base, mine, theirs)[0]?.subtasks).toEqual([step('s1', true), step('s2'), step('s3')]);
	});

	it('keeps a step edited on one device even if the other deleted it', () => {
		const mine = [todo('a', { subtasks: [step('s1', false, 'Book the hotel'), step('s2')] })];
		const theirs = [todo('a', { subtasks: [step('s2')] })];
		expect(mergeTodos(base, mine, theirs)[0]?.subtasks).toEqual([step('s1', false, 'Book the hotel'), step('s2')]);
	});

	it('deletes a step deleted on one side and untouched on the other', () => {
		const theirs = [todo('a', { subtasks: [step('s2')] })];
		expect(mergeTodos(base, base, theirs)[0]?.subtasks).toEqual([step('s2')]);
	});

	it('merges a step field by field: text from one side, done from the other', () => {
		const mine = [todo('a', { subtasks: [step('s1', false, 'Mine'), step('s2')] })];
		const theirs = [todo('a', { subtasks: [step('s1', true), step('s2')] })];
		expect(mergeTodos(base, mine, theirs)[0]?.subtasks[0]).toEqual(step('s1', true, 'Mine'));
	});

	it('merges steps alongside other field edits', () => {
		const mine = [todo('a', { text: 'Trip', subtasks: [step('s1'), step('s2'), step('mine')] })];
		const theirs = [todo('a', { priority: 'high', subtasks: [step('s1'), step('s2'), step('theirs')] })];
		const merged = mergeTodos(base, mine, theirs)[0];
		expect(merged).toMatchObject({ text: 'Trip', priority: 'high' });
		expect(merged?.subtasks.map((s) => s.id)).toEqual(['s1', 's2', 'theirs', 'mine']);
	});
});

describe('the checklist', () => {
	function seed(todos: Todo[]) {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(todos.map(toSaved)));
	}
	const saved = () => parseTodos(localStorage.getItem(STORAGE_KEY));
	const row = (text: string) => screen.getByText(text).closest('li') as HTMLElement;

	it('is built in the edit form: Enter adds a step instead of saving', async () => {
		const user = userEvent.setup();
		seed([todo('a', { text: 'Plan trip' })]);
		render(<App />);
		await user.click(screen.getByRole('button', { name: 'Edit "Plan trip"' }));
		await user.type(screen.getByLabelText('New step'), 'Book hotel{Enter}');
		await user.type(screen.getByLabelText('New step'), 'Rent car{Enter}');
		expect(screen.getByLabelText('Edit todo')).toBeInTheDocument();
		expect(screen.getByLabelText('New step')).toHaveFocus();
		await user.click(screen.getByRole('button', { name: 'Remove step "Rent car"' }));
		// A step typed but not added yet is saved too.
		await user.type(screen.getByLabelText('New step'), 'Pack');
		await user.click(screen.getByRole('button', { name: 'Save' }));
		expect(saved()[0]?.subtasks.map((s) => s.text)).toEqual(['Book hotel', 'Pack']);
	});

	it('shows progress on the row, opens to tick steps, and is found by search', async () => {
		const user = userEvent.setup();
		seed([todo('a', { text: 'Plan trip', subtasks: [step('s1', true, 'Book hotel'), step('s2', false, 'Rent car')] }), todo('b', { text: 'Other' })]);
		render(<App />);
		const toggle = within(row('Plan trip')).getByRole('button', { name: '1/2 steps done, "Plan trip"' });
		expect(toggle).toHaveTextContent('1/2');
		expect(toggle).toHaveAttribute('aria-expanded', 'false');
		expect(within(row('Plan trip')).getByRole('checkbox', { name: 'Plan trip' })).toHaveAccessibleDescription('1 of 2 steps done');

		await user.click(toggle);
		await user.click(screen.getByRole('checkbox', { name: 'Rent car' }));
		expect(saved()[0]?.subtasks).toEqual([step('s1', true, 'Book hotel'), step('s2', true, 'Rent car')]);
		expect(within(row('Plan trip')).getByRole('button', { name: /^2\/2 steps done/ })).toHaveTextContent('2/2');

		await user.type(screen.getByRole('searchbox'), 'rent car');
		expect(screen.queryByText('Other')).not.toBeInTheDocument();
		expect(screen.getByText('Plan trip')).toBeInTheDocument();
	});
});
