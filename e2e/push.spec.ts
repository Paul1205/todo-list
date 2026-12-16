import { expect, test } from '@playwright/test';

// Playwright's default headless shell keeps no notifications; the full browser, headless, does.
test.use({ channel: 'chromium' });

test('shows a reminder pushed to the service worker', async ({ page, context }, testInfo) => {
	test.skip(testInfo.project.name !== 'chromium', 'Pushes through the Chrome DevTools Protocol');
	await context.grantPermissions(['notifications']);
	await page.goto('./');
	await page.evaluate(async () => { await navigator.serviceWorker.ready; });

	// Deliver a push message as the push service would, without one. Wait until the worker is
	// activated: serviceWorker.ready resolves while it is still activating, and a push sent then
	// can be lost (the test failed now and then under load).
	const cdp = await context.newCDPSession(page);
	const registrations = new Map<string, string>();
	const activated = new Set<string>();
	const ready = new Promise<{ registrationId: string; scopeURL: string }>((resolve) => {
		const check = () => {
			for (const [registrationId, scopeURL] of registrations) {
				if (activated.has(registrationId)) resolve({ registrationId, scopeURL });
			}
		};
		cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations: updated }) => {
			for (const entry of updated) {
				if (entry.isDeleted) registrations.delete(entry.registrationId);
				else if (entry.scopeURL.endsWith('/todo-list/')) registrations.set(entry.registrationId, entry.scopeURL);
			}
			check();
		});
		cdp.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
			for (const version of versions) {
				if (version.status === 'activated') activated.add(version.registrationId);
			}
			check();
		});
	});
	await cdp.send('ServiceWorker.enable');
	const { registrationId, scopeURL } = await ready;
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
