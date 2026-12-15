import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const STORAGE_KEY = 'todo-list.todos';

/** Local date n days from today as YYYY-MM-DD, as the app stores it. */
export function isoDay(offset = 0): string {
	const date = new Date();
	date.setDate(date.getDate() + offset);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Opens the app with these todos saved, as if from an earlier visit. */
export async function openWith(page: Page, todos: unknown[] = []): Promise<void> {
	await page.goto('./');
	await page.evaluate(([key, value]) => { localStorage.setItem(key, value); }, [STORAGE_KEY, JSON.stringify(todos)] as const);
	await page.reload();
	await expect(page.getByRole('heading', { name: 'To-do list' })).toBeVisible();
}

export async function savedTodos(page: Page): Promise<Record<string, unknown>[]> {
	return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]') as Record<string, unknown>[], STORAGE_KEY);
}

/** Todo texts in on-screen order. */
export function rowTexts(page: Page) {
	return page.locator('.TodoItem .TodoText');
}

export const sample = [
	{ id: 'a', text: 'Write quarterly report', status: 'Active', priority: 'high', due: isoDay(-1), tags: ['work'], notes: 'Q4 numbers from finance' },
	{ id: 'b', text: 'Water the plants', status: 'Active', due: isoDay(0), repeat: 'weekly', tags: ['home'] },
	{ id: 'c', text: 'Buy groceries', status: 'Completed', tags: ['home'] },
	{ id: 'd', text: 'Plan weekend trip', status: 'Active', priority: 'low', due: isoDay(3) },
];

/** Runs axe against WCAG 2.2 A and AA and fails on any violation, listing them. */
export async function expectNoViolations(page: Page) {
	// Colours fade when the theme changes; checking contrast mid-fade sees colours nobody reads.
	await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
	const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
	const summary = violations.map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.map((node) => node.target.join(' ')).join(', ')})`);
	expect(summary).toEqual([]);
}
