import { expect, test } from '@playwright/test';
import { expectNoViolations, openMenu, openWith, sample } from './helpers';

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

		test('editing a todo has none', async ({ page }) => {
			await openWith(page, sample);
			await page.locator('.TodoItem', { hasText: 'Write quarterly report' }).hover();
			await page.getByRole('button', { name: 'Edit "Write quarterly report"' }).click();
			await expectNoViolations(page);
		});

		test('the menu with sync, backup and reminders has none', async ({ page }) => {
			await openWith(page, sample);
			await expectNoViolations(page, '.Header');
			await openMenu(page);
			await expectNoViolations(page, '[role="dialog"]');
		});

		test('the menu opens under its button, closes with Esc and returns focus', async ({ page }) => {
			await openWith(page, sample);
			const button = page.getByRole('button', { name: /^Sync and backup/ });
			await openMenu(page);
			const menu = page.getByRole('dialog', { name: 'Sync and backup' });
			const [buttonBox, menuBox] = [await button.boundingBox(), await menu.boundingBox()];
			const viewport = page.viewportSize();
			expect(buttonBox && menuBox && viewport).toBeTruthy();
			if (!buttonBox || !menuBox || !viewport) return;
			expect(menuBox.y).toBeGreaterThan(buttonBox.y + buttonBox.height);
			expect(menuBox.x).toBeGreaterThanOrEqual(0);
			expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(viewport.width);
			await expect(button).toHaveAttribute('aria-expanded', 'true');
			await page.getByLabel('Email').focus();
			await page.keyboard.press('Escape');
			await expect(menu).toBeHidden();
			await expect(button).toBeFocused();
			await expect(button).toHaveAttribute('aria-expanded', 'false');
			// A click outside closes it too.
			await openMenu(page);
			await page.getByRole('heading', { name: 'To-do list' }).click();
			await expect(menu).toBeHidden();
		});

		test('the Today view, with an overdue todo, and typed-date chips have none', async ({ page }) => {
			await openWith(page, sample);
			await page.getByRole('button', { name: /^Today/ }).click();
			await expect(page.getByText('1 overdue')).toBeVisible();
			await page.getByLabel('New todo').fill('Pay rent tomorrow at 9am !high');
			await expect(page.locator('.QuickChip')).toHaveCount(3);
			await expectNoViolations(page);
		});

		test('a checklist, open on its row and in the edit form, has none', async ({ page }) => {
			await openWith(page, [{ id: 'p', text: 'Plan trip', status: 'Active', subtasks: [{ id: 's1', text: 'Book hotel', done: true }, { id: 's2', text: 'Rent car', done: false }] }]);
			await page.getByRole('button', { name: /steps done, "Plan trip"$/ }).click();
			await expect(page.getByRole('checkbox', { name: 'Rent car' })).toBeVisible();
			await expectNoViolations(page);
			await page.locator('.TodoItem').hover();
			await page.getByRole('button', { name: 'Edit "Plan trip"' }).click();
			await expect(page.getByLabel('New step')).toBeVisible();
			// With a due date, the time picker shows too.
			await page.getByLabel('Due date').last().fill('2030-01-15');
			await expect(page.getByLabel('Due time')).toBeVisible();
			await expectNoViolations(page);
		});

		test('selection mode, with a todo selected, has none', async ({ page }) => {
			await openWith(page, sample);
			await page.getByRole('button', { name: 'Select', exact: true }).click();
			await page.getByRole('checkbox', { name: 'Select "Water the plants"' }).check();
			await expect(page.getByText('1 selected')).toBeVisible();
			await expectNoViolations(page);
		});

		test('Recently deleted, the Completed log and the full shortcut list have none', async ({ page }) => {
			const now = new Date().toISOString();
			await openWith(page, [
				...sample.map((todo) => (todo.status === 'Completed' ? { ...todo, completedAt: now } : todo)),
				{ id: 'x', text: 'Old idea', status: 'Active', deletedAt: now },
			]);
			await page.getByRole('button', { name: 'Completed', exact: true }).click();
			await expect(page.getByText(/done in the last 7 days/)).toBeVisible();
			await expect(page.getByRole('heading', { name: /^Today/ })).toBeVisible();
			await expectNoViolations(page);
			// The shortcuts are hidden on touch screens.
			const more = page.getByRole('button', { name: /more shortcuts/ });
			if (await more.isVisible()) {
				await more.click();
				await expect(page.getByText('On the task that has focus:')).toBeVisible();
			}
			await page.getByRole('button', { name: 'Recently deleted (1)' }).click();
			await expect(page.getByRole('heading', { name: 'Recently deleted' })).toBeFocused();
			await page.getByRole('button', { name: 'Delete all for good…' }).click();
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
