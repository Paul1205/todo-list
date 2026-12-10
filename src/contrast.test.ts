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

/** The colour declared in the rule for the given selector. */
function colorOf(selector: string): string {
	const rule = new RegExp(`${selector.replace(/\./g, '\\.')}\\s*\\{[^}]*?[^-]color:\\s*(#[0-9a-f]{6})`, 'i').exec(css);
	if (!rule?.[1]) throw new Error(`No #rrggbb color for ${selector}`);
	return rule[1];
}

describe('text contrast on the white page background', () => {
	it.each(['.TodoText.Active', '.TodoText.Completed'])('%s meets WCAG AA (4.5:1)', (selector) => {
		expect(contrast(colorOf(selector), '#ffffff')).toBeGreaterThanOrEqual(4.5);
	});
});
