import { expect, test, type Browser, type Page } from '@playwright/test';
import { CODE, FakeSupabase } from './fake-supabase';
import { expectNoViolations, openWith, rowTexts, sample } from './helpers';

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
	await page.getByText('Sync', { exact: false }).first().click();
	if (checkAccessibility) await expectNoViolations(page);
	await page.getByLabel('Email').fill(email);
	await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
	if (checkAccessibility) await expectNoViolations(page);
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
	await expectNoViolations(laptop);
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

	// Still signed in after a reload, with the list loaded from the account.
	await laptop.reload();
	await expect(rowTexts(laptop)).toHaveText([...sample.map((todo) => todo.text), 'Added on the phone']);
	await laptop.getByText('Sync', { exact: false }).first().click();
	await expect(laptop.getByText('Signed in as')).toBeVisible();

	// Signing out clears this device; the account keeps the list.
	await laptop.getByRole('button', { name: 'Sign out' }).click();
	await expect(laptop.getByLabel('Email')).toBeVisible();
	await expect(rowTexts(laptop)).toHaveCount(0);
	expect(server.texts()).toHaveLength(sample.length + 1);
	await laptop.reload();
	await expect(rowTexts(laptop)).toHaveCount(0);
});

test('a wrong code says so', async ({ browser }) => {
	const server = new FakeSupabase();
	const page = await device(browser, server);
	await page.getByText('Sync', { exact: false }).first().click();
	await page.getByLabel('Email').fill('alice@example.com');
	await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
	await page.getByLabel('Code from the email').fill('654321');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('alert')).toHaveText('Token has expired or is invalid');
	await page.emulateMedia({ colorScheme: 'dark' });
	await expectNoViolations(page);
});
