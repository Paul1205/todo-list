import { expect, test } from '@playwright/test';
import { expectNoViolations, openWith, sample } from './helpers';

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
