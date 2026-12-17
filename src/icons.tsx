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
	clock: (
		<>
			<circle cx="12" cy="12" r="8.5" />
			<path d="M12 7.5V12l3 2" />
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
	repeat: (
		<>
			<path d="M17 3l3 3-3 3" />
			<path d="M4 12v-1a5 5 0 0 1 5-5h11" />
			<path d="M7 21l-3-3 3-3" />
			<path d="M20 12v1a5 5 0 0 1-5 5H4" />
		</>
	),
	tag: (
		<>
			<path d="M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1l7.9 7.9a1.4 1.4 0 0 1 0 2l-6.1 6.1a1.4 1.4 0 0 1-2 0Z" />
			<circle cx="8.2" cy="8.2" r="1.3" fill="currentColor" stroke="none" />
		</>
	),
	sort: <path d="M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5" />,
	download: <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14" />,
	upload: <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 20h14" />,
	bell: (
		<>
			<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z" />
			<path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
		</>
	),
	note: <path d="M5 6h14M5 11h14M5 16h9" />,
	checklist: (
		<>
			<path d="m4 6.5 1.5 1.5L8 5.5M4 12.5 5.5 14 8 11.5M4 18.5 5.5 20 8 17.5" />
			<path d="M11.5 7h8.5M11.5 13h8.5M11.5 19h8.5" />
		</>
	),
	chevron: <path d="m6 9 6 6 6-6" />,
	more: (
		<>
			<circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none" />
			<circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
			<circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none" />
		</>
	),
	cloud: <path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.1 4.75 4.75 0 0 0 7 18.5Z" />,
	hourglass: <path d="M7 3.5h10M7 20.5h10M8 3.5v3a4 4 0 0 0 4 4 4 4 0 0 1 4 4v3M16 3.5v3a4 4 0 0 1-4 4 4 4 0 0 0-4 4v3" />,
	skip: (
		<>
			<path d="M5 6.5 12 12l-7 5.5Z" />
			<path d="M12 6.5 19 12l-7 5.5ZM19.5 6v12" />
		</>
	),
	restore: (
		<>
			<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5" />
			<path d="M4 4v4.5h4.5" />
		</>
	),
	history: (
		<>
			<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5" />
			<path d="M4 4v4.5h4.5M12 8v4l2.8 1.8" />
		</>
	),
	people: (
		<>
			<circle cx="9" cy="8.5" r="3.2" />
			<path d="M3.5 19.5a5.5 5.5 0 0 1 11 0M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.5 14.3a5.5 5.5 0 0 1 3 5.2" />
		</>
	),
	link: (
		<>
			<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" />
			<path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
		</>
	),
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
