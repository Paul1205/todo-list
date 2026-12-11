import type { ReactNode, SVGProps } from 'react';

// Small hand-drawn 24×24 stroke icons. They are decorative: every button that uses one
// carries its own accessible name, so the SVGs are hidden from assistive technology.
const PATHS = {
	plus: <path d="M12 5v14M5 12h14" />,
	pencil: (
		<>
			<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" />
			<path d="m13.5 6.5 4 4" />
		</>
	),
	trash: (
		<>
			<path d="M4 7h16M10 11v6M14 11v6" />
			<path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
		</>
	),
	sun: (
		<>
			<circle cx="12" cy="12" r="4" />
			<path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
		</>
	),
	moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />,
	check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
	flag: (
		<>
			<path d="M5 21V4" />
			<path d="M5 4h11l-2 4 2 4H5" />
		</>
	),
	calendar: (
		<>
			<rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
			<path d="M3.5 10h17M8 3v4M16 3v4" />
		</>
	),
	grip: (
		<>
			<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none" />
			<circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none" />
			<circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none" />
			<circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none" />
			<circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none" />
			<circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none" />
		</>
	),
	search: (
		<>
			<circle cx="11" cy="11" r="6.5" />
			<path d="m20 20-4.2-4.2" />
		</>
	),
	x: <path d="M6 6l12 12M18 6 6 18" />,
	sparkle: <path d="M12 3c.6 4.5 2.5 6.4 7 7-4.5.6-6.4 2.5-7 7-.6-4.5-2.5-6.4-7-7 4.5-.6 6.4-2.5 7-7Z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, ...props }: { name: IconName } & SVGProps<SVGSVGElement>) {
	return (
		<svg
			viewBox="0 0 24 24"
			width="18"
			height="18"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			focusable="false"
			{...props}
		>
			{PATHS[name]}
		</svg>
	);
}
