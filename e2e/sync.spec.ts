import { expect, test, type Browser, type Page } from '@playwright/test';
import { CODE, FakeSupabase } from './fake-supabase';
import { expectNoViolations, openMenu, openWith, rowTexts, sample } from './helpers';

// The real Supabase client library, built into the app, against a fake project: checks that the
// app calls Supabase the way the library and the SQL in supabase/schema.sql expect.
test.use({ serviceWorkers: 'block' });

async function device(browser: Browser, server: FakeSupabase, todos: unknown[] = []): Promise<Page> {
	const context = await browser.newContext();
	await server.attach(context);
	const page = await context.newPage();
	await openWith(page, todos);
	return page;
}

async function signIn(page: Page, email = 'alice@example.com', checkAccessibility = false) {
	await openMenu(page);
	// The open menu covers part of the page, which a person cannot reach until it closes: check
	// the menu (the page itself is checked with the menu closed).
	if (checkAccessibility) await expectNoViolations(page, '[role="dialog"]');
	await page.getByLabel('Email').fill(email);
	await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
	if (checkAccessibility) await expectNoViolations(page, '[role="dialog"]');
	await page.getByLabel('Code from the email').fill(CODE);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByText('Signed in as')).toContainText(email);
}

test('signs in with an emailed code and keeps two devices in step', async ({ browser }) => {
	const server = new FakeSupabase();

	// The laptop has todos from before; signing in puts them in the account.
	const laptop = await device(browser, server, sample);
	await signIn(laptop, 'alice@example.com', true);
	const otp = server.requests.find((request) => request.path === '/auth/v1/otp');
	expect(otp?.body).toMatchObject({ email: 'alice@example.com', create_user: true });
	// The sign-in link must come back to the app's own address, base path included.
	expect(otp?.search.get('redirect_to')).toBe('http://localhost:4173/todo-list/');
	await expect.poll(() => server.texts()).toEqual(sample.map((todo) => todo.text));
	await expect(laptop.getByText('All changes saved')).toBeVisible();
	await expectNoViolations(laptop, '[role="dialog"]');

	// Signed in, the menu offers a calendar link, through the real client library.
	await laptop.getByRole('button', { name: 'Get calendar link' }).click();
	const link = laptop.getByRole('textbox', { name: 'Calendar link' });
	await expect(link).toHaveValue(/^http:\/\/127\.0\.0\.1:54321\/functions\/v1\/calendar-feed\?token=[0-9a-f-]{36}$/);
	expect(await link.inputValue()).toContain(server.calendarToken ?? 'no token made');
	await expectNoViolations(laptop, '[role="dialog"]');
	// Saved as the app saves locally: fields at their defaults left out.
	expect(server.todos[3]).toEqual({ id: 'd', text: 'Plan weekend trip', status: 'Active', priority: 'low', due: sample[3]?.due });

	// The phone signs in to the same account and gets the list.
	const phone = await device(browser, server);
	await signIn(phone);
	await expect(rowTexts(phone)).toHaveText(sample.map((todo) => todo.text));

	// A change on the phone reaches the laptop when it comes back to the tab.
	await phone.getByLabel('New todo').fill('Added on the phone');
	await phone.getByLabel('New todo').press('Enter');
	await expect.poll(() => server.texts()).toContain('Added on the phone');
	await laptop.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
	await expect(rowTexts(laptop)).toContainText(['Added on the phone']);

	// Earlier versions, through the real client library: putting back the list as it was before
	// the phone's change takes that change out, on the server too; Undo brings it back.
	await laptop.getByRole('button', { name: 'Show earlier versions' }).click();
	const restore = laptop.getByRole('button', { name: /^Restore the list as it was today, .*, \d tasks$/ });
	await expect(restore).toBeFocused();
	await expectNoViolations(laptop, '[role="dialog"]');
	await restore.click();
	await expect(rowTexts(laptop)).toHaveText(sample.map((todo) => todo.text));
	await expect.poll(() => server.texts()).toEqual(sample.map((todo) => todo.text));
	await laptop.getByRole('button', { name: 'Undo' }).click();
	await expect.poll(() => server.texts()).toContain('Added on the phone');

	// Still signed in after a reload, with the list loaded from the account.
	await laptop.reload();
	await expect(rowTexts(laptop)).toHaveText([...sample.map((todo) => todo.text), 'Added on the phone']);
	await openMenu(laptop);
	await expect(laptop.getByText('Signed in as')).toBeVisible();

	// Signing out clears this device; the account keeps the list.
	await laptop.getByRole('button', { name: 'Sign out' }).click();
	await expect(laptop.getByLabel('Email')).toBeVisible();
	await expect(rowTexts(laptop)).toHaveCount(0);
	expect(server.texts()).toHaveLength(sample.length + 1);
	await laptop.reload();
	await expect(rowTexts(laptop)).toHaveCount(0);
});

test('deletes the account: the list leaves the server, this device keeps it, others stop syncing', async ({ browser }) => {
	const server = new FakeSupabase();
	const laptop = await device(browser, server, sample);
	await signIn(laptop);
	await expect.poll(() => server.texts()).toEqual(sample.map((todo) => todo.text));
	const phone = await device(browser, server);
	await signIn(phone);
	await expect(rowTexts(phone)).toHaveText(sample.map((todo) => todo.text));

	await laptop.getByRole('button', { name: 'Delete account…' }).click();
	await expectNoViolations(laptop, '[role="dialog"]');
	await laptop.getByRole('button', { name: 'Delete account', exact: true }).click();
	await expect(laptop.getByLabel('Email')).toBeVisible();
	expect(server.texts()).toEqual([]);
	expect(server.requests.some((request) => request.path === '/rest/v1/rpc/delete_my_account')).toBe(true);
	await expect(rowTexts(laptop)).toHaveText(sample.map((todo) => todo.text));
	await laptop.reload();
	await expect(rowTexts(laptop)).toHaveText(sample.map((todo) => todo.text));

	// The phone's next save is refused: it signs itself out, keeps its list and says why.
	await phone.getByLabel('New todo').fill('Made on the phone');
	await phone.getByLabel('New todo').press('Enter');
	await expect(phone.getByText(/^Your account was deleted on another device/)).toBeVisible();
	await expect(phone.getByLabel('Email')).toBeVisible();
	await expect(rowTexts(phone)).toHaveText([...sample.map((todo) => todo.text), 'Made on the phone']);
	expect(server.texts()).toEqual([]);
});

test('a wrong code says so', async ({ browser }) => {
	const server = new FakeSupabase();
	const page = await device(browser, server);
	await openMenu(page);
	await page.getByLabel('Email').fill('alice@example.com');
	await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
	await page.getByLabel('Code from the email').fill('654321');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('alert')).toHaveText('Token has expired or is invalid');
	await page.emulateMedia({ colorScheme: 'dark' });
	await expectNoViolations(page);
});
