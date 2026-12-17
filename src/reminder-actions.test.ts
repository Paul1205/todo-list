import { describe, expect, it } from 'vitest';
import { applyReminderAction } from '../supabase/functions/_shared/todo-actions';
import { actionKey, signAction, verifyAction } from '../supabase/functions/_shared/action-token';

const TZ = 'Europe/Berlin';
// 09:02 in Berlin on Tuesday Dec 15.
const NOW = new Date('2026-12-15T08:02:00Z');
const target = { todoId: 'a', due: '2026-12-15', time: '09:00' };

describe('a reminder button', () => {
	it('completes a todo, changing nothing else in the list', () => {
		const list = [{ id: 'z', text: 'Other', status: 'Active' }, { id: 'a', text: 'Dentist', status: 'Active', due: '2026-12-15', time: '09:00', notes: 'n', future: 1 }];
		const result = applyReminderAction(list, target, 'done', NOW, TZ);
		expect(result).toMatchObject({ outcome: 'done' });
		expect(result.todos).toEqual([list[0], { ...list[1], status: 'Completed', completedAt: NOW.toISOString() }]);
		expect(list[1]?.status).toBe('Active');
	});

	it('moves a repeating todo on by its rule, keeping its time and starting its checklist over', () => {
		const list = [{
			id: 'a', text: 'Standup', status: 'Active', due: '2026-12-15', time: '09:00', repeat: 'daily', weekdaysOnly: true,
			subtasks: [{ id: 's', text: 'Notes', done: true }],
		}];
		// Friday's reminder, pressed on Friday: next is Monday.
		const friday = { ...target, due: '2026-12-18' };
		const result = applyReminderAction([{ ...list[0], due: '2026-12-18' }], friday, 'done', new Date('2026-12-18T08:02:00Z'), TZ);
		expect(result).toMatchObject({ outcome: 'next', due: '2026-12-21', time: '09:00' });
		expect(result.todos?.[0]).toMatchObject({ status: 'Active', due: '2026-12-21', time: '09:00', subtasks: [{ id: 's', text: 'Notes', done: false }] });
	});

	it('remembers when a repeating todo was done, and moves its start date with it', () => {
		const list = [{ id: 'a', text: 'Report', status: 'Active', due: '2026-12-15', time: '09:00', start: '2026-12-12', repeat: 'weekly', history: ['2026-12-08T08:00:00.000Z'] }];
		const result = applyReminderAction(list, target, 'done', NOW, TZ);
		expect(result.todos?.[0]).toMatchObject({ due: '2026-12-22', start: '2026-12-19', history: ['2026-12-08T08:00:00.000Z', NOW.toISOString()] });
	});

	it('snoozes an hour from now, across midnight in the device time zone', () => {
		const late = { ...target, time: '23:30' };
		const list = [{ id: 'a', text: 'Late', status: 'Active', due: '2026-12-15', time: '23:30' }];
		const result = applyReminderAction(list, late, 'snooze', new Date('2026-12-15T22:40:00Z'), TZ);
		expect(result).toMatchObject({ outcome: 'snoozed', due: '2026-12-16', time: '00:40' });
	});

	it('leaves a todo alone that changed, was done or was deleted since the reminder', () => {
		const base = { id: 'a', text: 'Dentist', status: 'Active', due: '2026-12-15', time: '09:00' };
		for (const list of [[{ ...base, time: '10:00' }], [{ ...base, due: '2026-12-16' }], [{ ...base, status: 'Completed' }], [{ ...base, deletedAt: '2026-12-15T07:00:00.000Z' }], [], 'nonsense']) {
			expect(applyReminderAction(list, target, 'done', NOW, TZ)).toEqual({ todos: null, outcome: 'stale' });
		}
	});
});

describe('the token behind the buttons', () => {
	const claims = { userId: 'u', todoId: 'a', due: '2026-12-15', time: '09:00', timeZone: TZ, expires: Math.floor(NOW.getTime() / 1000) + 60 };

	it('round-trips, and is refused when altered, signed with another key or expired', async () => {
		const key = await actionKey('secret one');
		const token = await signAction(claims, key);
		expect(await verifyAction(token, key, NOW)).toEqual(claims);
		expect(await verifyAction(token, await actionKey('secret two'), NOW)).toBeNull();
		expect(await verifyAction(token, key, new Date(NOW.getTime() + 61_000))).toBeNull();
		const [body = '', signature = ''] = token.split('.');
		const otherBody = btoa(JSON.stringify({ v: 1, u: 'someone else', t: 'a', d: '2026-12-15', h: '09:00', z: TZ, x: claims.expires })).replace(/=+$/, '');
		expect(await verifyAction(`${otherBody}.${signature}`, key, NOW)).toBeNull();
		expect(await verifyAction(`${body}.`, key, NOW)).toBeNull();
		expect(await verifyAction(`${body}.${signature}.x`, key, NOW)).toBeNull();
		expect(await verifyAction(42, key, NOW)).toBeNull();
	});
});
