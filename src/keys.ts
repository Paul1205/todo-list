/** Input types that do not take typed text, so shortcuts still work while they have focus. */
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image']);

/** True when a key press is going into a text field, where shortcuts must not fire. */
export function isTyping(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	if (target instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(target.type);
	return target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
}

/**
 * True when the key press is the given letter. On layouts whose letters are not Latin (e.g.
 * Russian, where Ctrl+Z reports "я") fall back to the physical key, as native shortcuts do.
 */
export function isLetter(event: KeyboardEvent, letter: string): boolean {
	const key = event.key.toLowerCase();
	if (/^[a-z]$/.test(key)) return key === letter;
	return event.code === `Key${letter.toUpperCase()}`;
}
