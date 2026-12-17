import { memo, type ReactNode } from 'react';
import { Icon } from './icons';
import { useTheme } from './theme';
import { dateFromISO } from './dates';

const dateFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

/**
 * The header; `heading` replaces the app's name (with the list switcher, when signed in), and
 * `children` are extra buttons shown before the theme switch.
 */
export const Title = memo(function Title({ today, heading, children }: { today: string; heading?: ReactNode; children?: ReactNode }) {
	const [theme, toggleTheme] = useTheme();
	const next = theme === 'dark' ? 'light' : 'dark';

	return (
		<header className="Header">
			<div>
				<p className="Header-date">{dateFormat.format(dateFromISO(today))}</p>
				<h1>{heading ?? 'To-do list'}</h1>
			</div>
			<div className="Header-actions">
				<button
					type="button"
					className="IconButton HeaderButton"
					aria-label={`Switch to ${next} theme`}
					title={`Switch to ${next} theme`}
					onClick={toggleTheme}
				>
					<Icon name={theme === 'dark' ? 'sun' : 'moon'} />
				</button>
				{children}
			</div>
		</header>
	);
});
