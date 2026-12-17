import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import { readLaunch, sharedText, withoutLaunch } from './launch';
import { STORAGE_KEY } from './todos';
import { addInterval, todayISO } from './dates';

const BASE = 'https://paul1205.github.io/todo-list/';

describe('reading the launch address', () => {
	it('reads the shortcuts', () => {
		expect(readLaunch(`${BASE}?view=today`)).toEqual({ filter: 'Today', focusNew: false, shared: null, join: null });
		expect(readLaunch(`${BASE}?view=upcoming`)).toEqual({ filter: 'Upcoming', focusNew: false, shared: null, join: null });
		expect(readLaunch(`${BASE}?new`)).toEqual({ filter: null, focusNew: true, shared: null, join: null });
		expect(readLaunch(`${BASE}?view=nonsense`)).toEqual({ filter: null, focusNew: false, shared: null, join: null });
		expect(readLaunch(BASE)).toEqual({ filter: null, focusNew: false, shared: null, join: null });
	});

	it('joins what was shared without repeating it', () => {
		expect(sharedText('Read later', 'Great article https://example.com/a', 'https://example.com/a')).toBe('Read later Great article https://example.com/a');
		expect(sharedText('', '', 'https://example.com/a#part')).toBe('https://example.com/a#part');
		expect(sharedText('Same', 'Same', '')).toBe('Same');
		expect(sharedText('  ', '\n', '')).toBeNull();
		expect(sharedText('', 'x'.repeat(600), '')).toHaveLength(500);
		expect(readLaunch(`${BASE}?shared_title=Milk&shared_text=&shared_url=`)).toEqual({ filter: null, focusNew: true, shared: 'Milk', join: null });
	});

	it('takes only its own parameters out of the address', () => {
		expect(withoutLaunch(`${BASE}?view=today&code=abc&shared_text=x#top`)).toBe(`${BASE}?code=abc#top`);
		expect(withoutLaunch(`${BASE}?new`)).toBe(BASE);
	});
});

describe('opening the app from a shortcut or a share', () => {
	beforeEach(() => {
		localStorage.clear();
	});
	afterEach(() => {
		cleanup();
		window.history.replaceState(null, '', '/');
	});

	it('opens on the Upcoming view, and forgets the shortcut on reload', () => {
		window.history.replaceState(null, '', '/?view=upcoming');
		render(<App />);
		expect(screen.getByRole('button', { name: 'Upcoming' })).toHaveAttribute('aria-pressed', 'true');
		expect(window.location.search).toBe('');
	});

	it('puts shared text in the new-todo box, ready to add', async () => {
		const user = userEvent.setup();
		localStorage.setItem(STORAGE_KEY, '[]');
		window.history.replaceState(null, '', '/?shared_title=Call%20the%20plumber%20tomorrow&shared_url=https%3A%2F%2Fexample.com');
		render(<App />);
		const box = screen.getByLabelText('New todo');
		expect(box).toHaveFocus();
		expect(box).toHaveValue('Call the plumber tomorrow https://example.com');
		// Nothing is added until the person says so.
		expect(screen.queryAllByRole('listitem')).toHaveLength(0);
		await user.keyboard('{Enter}');
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as { text: string; due?: string }[];
		expect(saved[0]?.text).toBe('Call the plumber https://example.com');
		expect(saved[0]?.due).toBe(addInterval(todayISO(), 'daily'));
	});

	it('focuses the new-todo box for the New task shortcut', () => {
		window.history.replaceState(null, '', '/?new');
		render(<App />);
		expect(screen.getByLabelText('New todo')).toHaveFocus();
	});
});
