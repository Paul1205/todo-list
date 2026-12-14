import { useEffect, useState } from 'react';
import { msUntilMidnight, todayISO } from './dates';

/**
 * Today's local date as YYYY-MM-DD, updated at midnight. Rows compare due dates against it, so
 * a tab left open overnight relabels "Today" as overdue without a reload. Background tabs
 * throttle timers, so the date is also re-read when the tab becomes visible again.
 */
export function useToday(): string {
	const [today, setToday] = useState(todayISO);

	useEffect(() => {
		let timer = 0;
		const refresh = () => {
			setToday(todayISO());
			window.clearTimeout(timer);
			// A second past midnight, so the new day has certainly started.
			timer = window.setTimeout(refresh, msUntilMidnight() + 1000);
		};
		timer = window.setTimeout(refresh, msUntilMidnight() + 1000);
		const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			window.clearTimeout(timer);
			document.removeEventListener('visibilitychange', onVisible);
		};
	}, []);

	return today;
}
