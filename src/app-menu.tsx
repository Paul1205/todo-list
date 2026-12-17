import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Icon, type IconName } from './icons';

/** Browsers since 2024 have popovers: they close on Esc or a click outside and sit above the page. */
const SUPPORTS_POPOVER = typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

/** The gap between the button and the menu, in pixels. */
const GAP = 8;

interface AppMenuProps {
	/** The button's accessible name, which can carry a state such as "Sync and backup, offline". */
	label: string;
	/** The menu's own name. */
	title: string;
	icon: IconName;
	/** Shown as a coloured dot on the button; leave out for none. */
	dot?: string;
	/** Visible text: the button shows it, with a chevron, in place of the icon. */
	text?: string;
	/** Which edge of the button the panel lines up with: the end (right) by default. */
	align?: 'start' | 'end';
	buttonRef?: RefObject<HTMLButtonElement | null>;
	children: ReactNode;
}

/**
 * A button in the header that opens a panel under it. The panel's contents stay mounted while it
 * is closed, so a half-finished sign-in survives closing and reopening it.
 */
export function AppMenu({ label, title, icon, dot, text, align = 'end', buttonRef: givenRef, children }: AppMenuProps) {
	const id = useId();
	const [open, setOpen] = useState(false);
	const ownRef = useRef<HTMLButtonElement>(null);
	const buttonRef = givenRef ?? ownRef;
	const panelRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const button = buttonRef.current;
		const panel = panelRef.current;
		if (!SUPPORTS_POPOVER || !button || !panel) return;
		// A popover sits in the page's top layer, so it is placed against the page, under the button.
		const place = () => {
			const rect = button.getBoundingClientRect();
			panel.style.top = `${String(rect.bottom + window.scrollY + GAP)}px`;
			if (align === 'start') panel.style.left = `${String(rect.left + window.scrollX)}px`;
			else panel.style.right = `${String(document.documentElement.clientWidth - rect.right - window.scrollX)}px`;
		};
		const beforeToggle = (event: ToggleEvent) => {
			if (event.newState === 'open') place();
		};
		const toggle = (event: ToggleEvent) => {
			setOpen(event.newState === 'open');
		};
		panel.addEventListener('beforetoggle', beforeToggle);
		panel.addEventListener('toggle', toggle);
		window.addEventListener('resize', place);
		return () => {
			panel.removeEventListener('beforetoggle', beforeToggle);
			panel.removeEventListener('toggle', toggle);
			window.removeEventListener('resize', place);
		};
	}, [align, buttonRef]);

	// Without popovers, the button shows and hides the panel itself, and Esc closes it from
	// anywhere on the page, as a popover does, even if focus has left the panel.
	useEffect(() => {
		if (SUPPORTS_POPOVER || !open) return;
		const closeOnEscape = (event: globalThis.KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) return;
			event.preventDefault();
			setOpen(false);
			buttonRef.current?.focus();
		};
		document.addEventListener('keydown', closeOnEscape);
		return () => { document.removeEventListener('keydown', closeOnEscape); };
	}, [open, buttonRef]);

	return (
		<div className={`AppMenu${align === 'start' ? ' AppMenu--start' : ''}`}>
			<button
				ref={buttonRef}
				type="button"
				className={text === undefined ? 'IconButton HeaderButton AppMenu-button' : 'AppMenu-textButton'}
				aria-label={label}
				title={text === undefined ? label : undefined}
				aria-expanded={open}
				aria-controls={id}
				popoverTarget={SUPPORTS_POPOVER ? id : undefined}
				onClick={SUPPORTS_POPOVER ? undefined : () => { setOpen((wasOpen) => !wasOpen); }}
			>
				{text === undefined ? <Icon name={icon} /> : <span className="AppMenu-text">{text}</span>}
				{text !== undefined && <Icon name="chevron" className="AppMenu-chevron" width={20} height={20} />}
				{dot && <span className="AppMenu-dot" data-status={dot} />}
			</button>
			<div
				ref={panelRef}
				id={id}
				className="AppMenu-panel"
				role="dialog"
				aria-label={title}
				popover={SUPPORTS_POPOVER ? 'auto' : undefined}
				hidden={!SUPPORTS_POPOVER && !open}
			>
				{children}
			</div>
		</div>
	);
}
