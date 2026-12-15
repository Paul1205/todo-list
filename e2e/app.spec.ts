import { expect, test } from '@playwright/test';
import { isoDay, openMenu, openWith, rowTexts, sample, savedTodos } from './helpers';

test('adds a todo with tags and a priority, and keeps it after a reload', async ({ page }) => {
	await openWith(page);
	await page.getByLabel('New todo').fill('Buy milk #errands');
	await page.getByLabel('Priority').selectOption('high');
	await page.getByLabel('New todo').press('Enter');

	const row = page.locator('.TodoItem', { hasText: 'Buy milk' });
	await expect(row.getByText('#errands')).toBeVisible();
	await expect(row.getByText('High', { exact: true })).toBeVisible();

	await page.reload();
	await expect(rowTexts(page)).toHaveText(['Buy milk']);
	expect(await savedTodos(page)).toEqual([expect.objectContaining({ text: 'Buy milk', priority: 'high', tags: ['errands'] })]);
});

test('reorders by dragging the handle with a real pointer', async ({ page, isMobile }) => {
	test.skip(isMobile, 'Covered on desktop; touch dragging is the same pointer code.');
	await openWith(page, sample);
	const row = page.locator('.TodoItem', { hasText: 'Write quarterly report' });
	await row.hover();
	const handle = page.getByRole('button', { name: 'Reorder "Write quarterly report"' });
	const box = await handle.boundingBox();
	const target = await page.locator('.TodoItem', { hasText: 'Buy groceries' }).boundingBox();
	if (!box || !target) throw new Error('Not laid out');

	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	// Several steps, like a real drag, past the middle of the third row.
	await page.mouse.move(box.x + box.width / 2, target.y + target.height * 0.75, { steps: 12 });
	await page.mouse.up();

	await expect(rowTexts(page)).toHaveText(['Water the plants', 'Buy groceries', 'Write quarterly report', 'Plan weekend trip']);
	expect((await savedTodos(page)).map((todo) => todo.id)).toEqual(['b', 'c', 'a', 'd']);
});

test('undoes a delete with Ctrl+Z straight away, with focus on the next row', async ({ page }) => {
	await openWith(page, sample);
	const remove = page.getByRole('button', { name: 'Delete "Water the plants"' });
	await remove.focus();
	await remove.press('Enter');
	await expect(rowTexts(page)).toHaveCount(3);
	await expect(page.getByRole('checkbox', { name: 'Buy groceries' })).toBeFocused();

	await page.keyboard.press('ControlOrMeta+z');
	await expect(rowTexts(page)).toHaveText(['Write quarterly report', 'Water the plants', 'Buy groceries', 'Plan weekend trip']);
});

test('checking off a repeating todo moves it to its next date', async ({ page }) => {
	await openWith(page, sample);
	await page.getByRole('checkbox', { name: 'Water the plants' }).check({ force: true }).catch(() => undefined);
	await expect(page.getByText(/"Water the plants" next due/)).toBeVisible();
	await expect(page.getByRole('checkbox', { name: 'Water the plants' })).not.toBeChecked();
	expect((await savedTodos(page)).find((todo) => todo.id === 'b')).toMatchObject({ status: 'Active', due: isoDay(7) });
});

test('sorts by due date without changing the saved order', async ({ page }) => {
	await openWith(page, sample);
	await page.getByLabel('Sort by').selectOption('due');
	await expect(rowTexts(page)).toHaveText(['Write quarterly report', 'Water the plants', 'Plan weekend trip', 'Buy groceries']);
	await expect(page.getByRole('button', { name: /^Reorder/ })).toHaveCount(0);
	expect((await savedTodos(page)).map((todo) => todo.id)).toEqual(['a', 'b', 'c', 'd']);
});

test('shows changes made in another tab', async ({ page, context }) => {
	await openWith(page, sample);
	const other = await context.newPage();
	await other.goto('./');
	await other.getByLabel('New todo').fill('From the other tab');
	await other.getByLabel('New todo').press('Enter');

	await expect(page.locator('.TodoItem', { hasText: 'From the other tab' })).toBeVisible();
	await page.getByRole('checkbox', { name: 'Plan weekend trip' }).click();
	await expect(other.getByRole('checkbox', { name: 'Plan weekend trip' })).toBeChecked();
});

test('exports a backup and imports it back', async ({ page }, testInfo) => {
	await openWith(page, sample);
	await openMenu(page);
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Export backup' }).click();
	const file = await download;
	expect(file.suggestedFilename()).toBe(`todo-list-${isoDay(0)}.json`);
	const path = testInfo.outputPath('backup.json');
	await file.saveAs(path);

	// Wipe the list, then restore it from the file.
	await openWith(page, [{ id: 'z', text: 'Something else', status: 'Active' }]);
	await openMenu(page);
	await page.getByLabel('Backup file').setInputFiles(path);
	await expect(page.getByText('Imported 4 todos')).toBeVisible();
	await expect(rowTexts(page)).toHaveText(sample.map((todo) => todo.text));
	expect(await savedTodos(page)).toEqual(sample);
});

test('works offline after the first visit', async ({ page, context, browserName }) => {
	test.skip(browserName !== 'chromium', 'Service workers are tested in Chromium.');
	// First visit: the service worker installs, precaches the app, and the app says so once.
	await page.goto('./');
	await expect(page.getByText('Ready to work offline.')).toBeVisible();
	await page.evaluate(async () => { await navigator.serviceWorker.ready; });

	// The worker does not take over the already-open page ('prompt' mode never claims clients),
	// but it serves every later load, offline included.
	await openWith(page, sample);
	await expect(page.getByText('Ready to work offline.')).toHaveCount(0);

	await context.setOffline(true);
	await page.reload();
	expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
	await expect(page.getByRole('heading', { name: 'To-do list' })).toBeVisible();
	await expect(rowTexts(page)).toHaveText(sample.map((todo) => todo.text));
	await page.getByLabel('New todo').fill('Added offline');
	await page.getByLabel('New todo').press('Enter');
	await expect(page.locator('.TodoItem', { hasText: 'Added offline' })).toBeVisible();
	await context.setOffline(false);
});

test('installable: manifest and icons are served under the base path', async ({ page, request }) => {
	await openWith(page);
	const href = await page.locator('link[rel="manifest"]').getAttribute('href');
	expect(href).toBe('/todo-list/manifest.webmanifest');
	const manifest = (await (await request.get(href ?? '')).json()) as { icons: { src: string }[]; start_url: string };
	expect(manifest.start_url).toBe('.');
	for (const icon of manifest.icons) {
		const response = await request.get(new URL(icon.src, page.url()).href);
		expect(response.ok(), icon.src).toBe(true);
	}
});

test('adds a todo from typed words and moves an overdue one to today', async ({ page }) => {
	await openWith(page, sample);
	await page.getByLabel('New todo').fill('Call Ana tomorrow !high #family');
	await page.getByLabel('New todo').press('Enter');
	const row = page.locator('.TodoItem', { hasText: 'Call Ana' });
	await expect(row.locator('.TodoText')).toHaveText('Call Ana');
	await expect(row.locator('.TodoMeta')).toContainText('High');
	await expect(row.locator('.TodoMeta')).toContainText('Tomorrow');
	await expect(row.locator('.TodoMeta')).toContainText('#family');

	// A time, typed or picked.
	await page.getByLabel('New todo').fill('Dentist tomorrow at 3pm');
	await expect(page.locator('.QuickChip', { hasText: 'At 3:00 PM' })).toBeVisible();
	await page.getByLabel('New todo').press('Enter');
	const dentist = page.locator('.TodoItem', { hasText: 'Dentist' });
	await expect(dentist.locator('.TodoMeta')).toContainText('Tomorrow, 3:00 PM');
	expect((await savedTodos(page)).find((todo) => todo.text === 'Dentist')).toMatchObject({ due: isoDay(1), time: '15:00' });
	await dentist.hover();
	await dentist.getByRole('button', { name: 'Edit "Dentist"' }).click();
	await page.getByLabel('Due time').fill('16:45');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(dentist.locator('.TodoMeta')).toContainText('Tomorrow, 4:45 PM');

	await page.getByRole('button', { name: 'Move "Write quarterly report" to today' }).click();
	await expect(page.locator('.TodoItem', { hasText: 'Write quarterly report' }).locator('.TodoMeta')).toContainText('Today');
	expect((await savedTodos(page)).find((todo) => todo.id === 'a')?.due).toBe(isoDay(0));
});

test('shows a reminder pushed to the service worker', async ({ page, context }, testInfo) => {
	test.skip(testInfo.project.name !== 'chromium', 'Pushes through the Chrome DevTools Protocol');
	await context.grantPermissions(['notifications']);
	await page.goto('./');
	await page.evaluate(async () => { await navigator.serviceWorker.ready; });

	// Deliver a push message as the push service would, without one.
	const cdp = await context.newCDPSession(page);
	const registration = new Promise<{ registrationId: string; scopeURL: string }>((resolve) => {
		cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
			const found = registrations.find((entry) => entry.scopeURL.endsWith('/todo-list/') && !entry.isDeleted);
			if (found) resolve(found);
		});
	});
	await cdp.send('ServiceWorker.enable');
	const { registrationId, scopeURL } = await registration;
	await cdp.send('ServiceWorker.deliverPushMessage', {
		origin: new URL(scopeURL).origin,
		registrationId,
		data: JSON.stringify({ title: 'Dentist', body: 'Due now', tag: 'todo-a' }),
	});

	await expect.poll(() => page.evaluate(async () => {
		const notifications = await (await navigator.serviceWorker.ready).getNotifications();
		return notifications.map(({ title, body, tag }) => ({ title, body, tag }));
	})).toEqual([{ title: 'Dentist', body: 'Due now', tag: 'todo-a' }]);
});
