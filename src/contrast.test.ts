// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');

/** WCAG 2.x relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
	const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
		const v = parseInt(hex.slice(i, i + 2), 16) / 255;
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
	return (hi + 0.05) / (lo + 0.05);
}

const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];

/** The value of a `--name: light-dark(#light, #dark)` design token for one theme. */
function token(name: string, theme: Theme): string {
	const match = new RegExp(`--${name}:\\s*light-dark\\((#[0-9a-f]{6}),\\s*(#[0-9a-f]{6})\\)`, 'i').exec(css);
	const value = match?.[theme === 'light' ? 1 : 2];
	if (!value) throw new Error(`No light-dark() #rrggbb token --${name}`);
	return value;
}

// [foreground, background, minimum ratio]. 4.5:1 is WCAG AA for text; 3:1 is the AA minimum
// for user-interface components such as the checkbox outline (WCAG 1.4.11).
const PAIRS: [string, string, number][] = [
	['text', 'bg', 4.5],
	['text', 'surface', 4.5],
	['text', 'surface-hover', 4.5],
	['text', 'surface-sunken', 4.5],
	['muted', 'bg', 4.5],
	['muted', 'surface', 4.5],
	['muted', 'surface-hover', 4.5],
	['muted', 'surface-sunken', 4.5],
	['accent', 'surface', 4.5],
	['accent', 'surface-hover', 4.5],
	['medium', 'surface', 4.5],
	['medium', 'surface-hover', 4.5],
	['low', 'surface', 4.5],
	['low', 'surface-hover', 4.5],
	['danger', 'surface-hover', 4.5],
	['bg', 'text', 4.5], // the undo toast inverts the page colours
	['accent-text', 'accent', 4.5],
	['accent-text', 'accent-hover', 4.5],
	['danger', 'surface', 4.5],
	['danger', 'danger-soft', 4.5],
	['danger', 'surface-sunken', 4.5], // the Overdue heading in Upcoming
	['accent', 'accent-soft', 4.5], // what a typed date was read as
	// The menu button's sync dot (a non-text graphic, so 3:1).
	['success', 'surface', 3],
	['border-strong', 'surface', 3],
	['border-strong', 'surface-hover', 3],
];

describe.each(THEMES)('%s theme contrast', (theme) => {
	it.each(PAIRS)('--%s on --%s meets %s:1', (fg, bg, min) => {
		expect(contrast(token(fg, theme), token(bg, theme))).toBeGreaterThanOrEqual(min);
	});
});
