// Renders the PNG app icons in public/ from the logo in public/favicon.svg.
// Run after changing the logo: node scripts/generate-icons.mjs
// Uses the Chromium that Playwright drives (npx playwright install chromium).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const logo = await readFile(`${publicDir}favicon.svg`, 'utf8');
// The check mark, without the logo's rounded square: maskable and Apple icons need a full-bleed
// background, because the platform applies its own shape.
const mark = logo.match(/<path[^>]*\/>/)?.[0];
if (!mark) throw new Error('No <path> in favicon.svg');
const background = logo.match(/fill="(#[0-9a-f]{3,8})"/i)?.[1] ?? '#4f46e5';

const icons = [
	// Regular icons: the logo as is, rounded corners and all.
	{ file: 'icon-192.png', size: 192, svg: logo },
	{ file: 'icon-512.png', size: 512, svg: logo },
	// Maskable: the platform may crop to a circle, so the mark stays inside the central 80%.
	{ file: 'icon-maskable-512.png', size: 512, svg: square(0.8) },
	// iOS rounds the corners itself and shows transparency as black.
	{ file: 'apple-touch-icon.png', size: 180, svg: square(0.9) },
];

function square(scale) {
	const offset = (64 * (1 - scale)) / 2;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${background}"/><g transform="translate(${String(offset)} ${String(offset)}) scale(${String(scale)})">${mark}</g></svg>`;
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
	for (const { file, size, svg } of icons) {
		const page = await browser.newPage({ viewport: { width: size, height: size } });
		const sized = svg.replace('<svg ', `<svg width="${String(size)}" height="${String(size)}" `);
		await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${sized}`);
		await page.screenshot({ path: `${publicDir}${file}`, omitBackground: true });
		await page.close();
		console.log(`public/${file}`);
	}
} finally {
	await browser.close();
}
