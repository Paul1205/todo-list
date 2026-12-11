import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App';
import { THEME_KEY } from './theme';

beforeEach(() => {
	localStorage.clear();
	delete document.documentElement.dataset.theme;
});
afterEach(() => {
	cleanup();
});

describe('theme', () => {
	it('defaults to light when the OS preference is unknown, and toggles and remembers the choice', async () => {
		const user = userEvent.setup();
		render(<App />);
		expect(document.documentElement.dataset.theme).toBe('light');

		await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
		expect(document.documentElement.dataset.theme).toBe('dark');
		expect(localStorage.getItem(THEME_KEY)).toBe('dark');
		cleanup();

		render(<App />);
		expect(document.documentElement.dataset.theme).toBe('dark');
		await user.click(screen.getByRole('button', { name: 'Switch to light theme' }));
		expect(document.documentElement.dataset.theme).toBe('light');
	});

	it('follows a theme picked in another tab', () => {
		render(<App />);
		localStorage.setItem(THEME_KEY, 'dark');
		act(() => {
			window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: 'dark', storageArea: localStorage }));
		});
		expect(document.documentElement.dataset.theme).toBe('dark');
	});

	it('ignores an invalid saved value', () => {
		localStorage.setItem(THEME_KEY, 'purple');
		render(<App />);
		expect(document.documentElement.dataset.theme).toBe('light');
	});
});
