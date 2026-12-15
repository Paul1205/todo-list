import { expect, test } from '@playwright/test';

// Playwright's default headless shell keeps no notifications; the full browser, headless, does.
test.use({ channel: 'chromium' });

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
