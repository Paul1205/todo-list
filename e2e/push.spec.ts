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
	const deliver = (payload: unknown) => cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(scopeURL).origin, registrationId, data: JSON.stringify(payload) });
	const shown = () => page.evaluate(async () => {
		const notifications = await (await navigator.serviceWorker.ready).getNotifications();
		// TypeScript's DOM types lack Notification.actions, which Chromium has.
		return notifications.map((n) => ({ title: n.title, body: n.body, tag: n.tag, actions: (n as Notification & { actions: { action: string }[] }).actions.map((a) => a.action) }));
	});

	// DevTools now and then drops a push delivered right after another (1 run in 6 here), which a
	// real push service retries. So deliver again until it shows: the same tag only replaces it.
	const show = async (payload: Record<string, string> & { tag: string }) => {
		await expect(async () => {
			await deliver(payload);
			await expect.poll(async () => (await shown()).some((n) => n.tag === payload.tag), { timeout: 2000 }).toBe(true);
		}).toPass({ timeout: 15_000 });
		return (await shown()).find((n) => n.tag === payload.tag);
	};

	// A summary: no buttons.
	expect(await show({ title: '2 tasks due today', body: 'Dentist, Later', tag: 'todo-list-due' }))
		.toEqual({ title: '2 tasks due today', body: 'Dentist, Later', tag: 'todo-list-due', actions: [] });

	// A reminder about one todo, with what its buttons need: Done and Snooze.
	expect(await show({ title: 'Dentist', body: 'Due now', tag: 'todo-a', actionUrl: 'https://example.supabase.co/functions/v1/send-reminders', token: 'signed' }))
		.toEqual({ title: 'Dentist', body: 'Due now', tag: 'todo-a', actions: ['done', 'snooze'] });

	// Buttons only ever post to HTTPS: a payload pointing elsewhere gets none.
	expect((await show({ title: 'Odd', body: 'Due now', tag: 'todo-b', actionUrl: 'http://example.com/', token: 'signed' }))?.actions).toEqual([]);
});
