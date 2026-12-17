import { Icon } from './icons';
import { useId, useState } from 'react';
import { MAX_EVERY, NO_REPEAT, PRIORITIES, PRIORITY_LABELS, isPriority, repeatUnit, type Priority, type RepeatRule } from './todos';

/** The repeat menu: the weekday option is a daily repeat that skips weekends. */
const REPEAT_CHOICES = [
	['none', "Doesn't repeat"],
	['daily', 'Daily'],
	['weekdays', 'Every weekday'],
	['weekly', 'Weekly'],
	['monthly', 'Monthly'],
	['yearly', 'Yearly'],
] as const;

type RepeatChoice = (typeof REPEAT_CHOICES)[number][0];

function choiceOf(rule: RepeatRule): RepeatChoice {
	return rule.repeat === 'daily' && rule.weekdaysOnly ? 'weekdays' : rule.repeat;
}

function ruleFor(choice: RepeatChoice, current: RepeatRule): RepeatRule {
	if (choice === 'none') return NO_REPEAT;
	const keep = current.repeat === 'none' ? NO_REPEAT : current;
	if (choice === 'weekdays') return { ...keep, repeat: 'daily', every: 1, weekdaysOnly: true };
	return { ...keep, repeat: choice, weekdaysOnly: false };
}

interface TodoFieldsProps {
	priority: Priority;
	setPriority: (priority: Priority) => void;
	due: string | null;
	setDue: (due: string | null) => void;
	/** HH:MM or null. The time picker shows once there is a due date. */
	time: string | null;
	setTime: (time: string | null) => void;
	repeat: RepeatRule;
	setRepeat: (repeat: RepeatRule) => void;
	/** The start date picker, in the edit form only (quick add reads "start mon" instead). */
	start?: string | null;
	setStart?: (start: string | null) => void;
}

/** Opens the date or time picker on a click anywhere in the pill (its own icon is hidden). */
function openPicker(event: { currentTarget: HTMLInputElement }) {
	try {
		event.currentTarget.showPicker();
	} catch {
		// Not supported, or not allowed here: typing the value still works.
	}
}

/** The priority, due-date and repeat pickers shared by the new-todo form and the edit form. */
export function TodoFieldsInputs({ priority, setPriority, due, setDue, time, setTime, repeat, setRepeat, start = null, setStart }: TodoFieldsProps) {
	return (
		<>
			<label className={`Field Field--priority-${priority}`}>
				<Icon name="flag" width={15} height={15} />
				<select
					aria-label="Priority"
					value={priority}
					onChange={(event) => { if (isPriority(event.target.value)) setPriority(event.target.value); }}
				>
					{PRIORITIES.map((option) => (
						<option key={option} value={option}>{PRIORITY_LABELS[option]}</option>
					))}
				</select>
			</label>
			<label className={`Field Field--date${due ? ' hasValue' : ''}`}>
				<Icon name="calendar" width={15} height={15} />
				{/* Shown instead of the browser's empty-date mask (mm/dd/yyyy) until focused. */}
				{!due && <span className="Field-placeholder" aria-hidden="true">Due date</span>}
				<input
					aria-label="Due date"
					type="date"
					value={due ?? ''}
					onChange={(event) => { setDue(event.target.value || null); }}
					// The picker icon is hidden for a cleaner pill, so a click anywhere opens the picker.
					onClick={(event) => {
						try {
							event.currentTarget.showPicker();
						} catch {
							// Not supported, or not allowed here: typing the date still works.
						}
					}}
				/>
			</label>
			{due && (
				<label className={`Field Field--time${time ? ' hasValue' : ''}`}>
					<Icon name="clock" width={15} height={15} />
					{!time && <span className="Field-placeholder" aria-hidden="true">Time</span>}
					<input
						aria-label="Due time"
						type="time"
						value={time ?? ''}
						onChange={(event) => { setTime(event.target.value || null); }}
						onClick={(event) => {
							try {
								event.currentTarget.showPicker();
							} catch {
								// Not supported, or not allowed here: typing the time still works.
							}
						}}
					/>
				</label>
			)}
			<label className={`Field Field--repeat${repeat.repeat === 'none' ? '' : ' hasValue'}`}>
				<Icon name="repeat" width={15} height={15} />
				<select
					aria-label="Repeat"
					value={choiceOf(repeat)}
					onChange={(event) => {
						const choice = REPEAT_CHOICES.find(([value]) => value === event.target.value)?.[0];
						if (choice) setRepeat(ruleFor(choice, repeat));
					}}
				>
					{REPEAT_CHOICES.map(([value, label]) => (
						<option key={value} value={value}>{label}</option>
					))}
				</select>
			</label>
			{repeat.repeat !== 'none' && <RepeatDetails rule={repeat} setRule={setRepeat} />}
			{setStart && (
				<label className={`Field Field--date Field--start${start ? ' hasValue' : ''}`} title="Until then it stays out of Today, Upcoming and Active">
					<Icon name="hourglass" width={15} height={15} />
					{!start && <span className="Field-placeholder" aria-hidden="true">Start date</span>}
					<input
						aria-label="Start date"
						type="date"
						value={start ?? ''}
						onChange={(event) => { setStart(event.target.value || null); }}
						onClick={openPicker}
					/>
				</label>
			)}
		</>
	);
}

/** How often, and whether to count from the day it is done: shown once a todo repeats. */
function RepeatDetails({ rule, setRule }: { rule: RepeatRule; setRule: (rule: RepeatRule) => void }) {
	const unitId = useId();
	// What is typed, which may be empty or out of range for a moment; the rule takes valid numbers.
	const [everyText, setEveryText] = useState(String(rule.every));
	if (rule.repeat === 'none') return null;
	return (
		<>
			{!rule.weekdaysOnly && (
				<span className="Field Field--every hasValue">
					<label htmlFor={`${unitId}-every`}>Every</label>
					<input
						id={`${unitId}-every`}
						type="number"
						inputMode="numeric"
						min={1}
						max={MAX_EVERY}
						value={everyText}
						aria-describedby={unitId}
						onChange={(event) => {
							setEveryText(event.target.value);
							const every = Number(event.target.value);
							if (Number.isInteger(every) && every >= 1 && every <= MAX_EVERY) setRule({ ...rule, every });
						}}
						onBlur={() => { setEveryText(String(rule.every)); }}
					/>
					<span id={unitId}>{repeatUnit(rule.repeat, rule.every)}</span>
				</span>
			)}
			<label className={`Field Field--after${rule.afterDone ? ' hasValue' : ''}`}>
				<input
					type="checkbox"
					checked={rule.afterDone}
					onChange={(event) => { setRule({ ...rule, afterDone: event.target.checked }); }}
				/>
				After done
			</label>
		</>
	);
}
