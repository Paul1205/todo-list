import { memo } from 'react';
import { Icon } from './icons';
import { useTheme } from './theme';
import { dateFromISO } from './dates';

const dateFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

export const Title = memo(function Title({ today }: { today: string }) {
	const [theme, toggleTheme] = useTheme();
	const next = theme === 'dark' ? 'light' : 'dark';

	return (
		<header className="Header">
			<div>
				<p className="Header-date">{dateFormat.format(dateFromISO(today))}</p>
				<h1>To-do list</h1>
			</div>
			<button
				type="button"
				className="IconButton ThemeToggle"
				aria-label={`Switch to ${next} theme`}
				title={`Switch to ${next} theme`}
				onClick={toggleTheme}
			>
				<Icon name={theme === 'dark' ? 'sun' : 'moon'} />
			</button>
		</header>
	);
});
