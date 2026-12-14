import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openWith, sample } from './helpers';

/** Runs axe against WCAG 2.2 A and AA and fails on any violation, listing them. */
async function expectNoViolations(page: Page) {
	const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
	const summary = violations.map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.map((node) => node.target.join(' ')).join(', ')})`);
	expect(summary).toEqual([]);
}

for (const colorScheme of ['light', 'dark'] as const) {
	test.describe(`${colorScheme} theme`, () => {
		test.use({ colorScheme });

		test('the list has no accessibility violations', async ({ page }) => {
			await openWith(page, sample);
			await expectNoViolations(page);
		});

		test('an empty list has none', async ({ page }) => {
			await openWith(page);
			await expectNoViolations(page);
		});

		test('editing a todo, and the backup section, have none', async ({ page }) => {
			await openWith(page, sample);
			await page.locator('.TodoItem', { hasText: 'Write quarterly report' }).hover();
			await page.getByRole('button', { name: 'Edit "Write quarterly report"' }).click();
			await page.getByText('Backup & reminders').click();
			await expectNoViolations(page);
		});

		test('the undo toast has none', async ({ page }) => {
			await openWith(page, sample);
			await page.getByRole('button', { name: 'Delete "Buy groceries"' }).click({ force: true });
			await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
			await expectNoViolations(page);
		});
	});
}
