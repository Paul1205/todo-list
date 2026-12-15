import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
// The production build, served under the same base path as GitHub Pages, so a broken asset,
// manifest or service-worker path fails here rather than on the live site.
const BASE = '/todo-list/';

export default defineConfig({
	testDir: './e2e',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: 0,
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: {
		baseURL: `http://localhost:${String(PORT)}${BASE}`,
		trace: 'retain-on-failure',
		// Locally, CHROMIUM_PATH can point at an existing Chromium instead of Playwright's download.
		launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
	},
	projects: [
		{ name: 'chromium', use: { ...devices['Desktop Chrome'] } },
		{ name: 'mobile', use: { ...devices['Pixel 7'] } },
	],
	webServer: {
		command: `npx vite build && npx vite preview --port ${String(PORT)} --strictPort`,
		// A Supabase project that does not exist: e2e/fake-supabase.ts answers for it.
		env: { BASE_PATH: BASE, VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_ANON_KEY: 'e2e-anon-key' },
		url: `http://localhost:${String(PORT)}${BASE}`,
		reuseExistingServer: !process.env.CI,
		timeout: 120_000,
	},
});
