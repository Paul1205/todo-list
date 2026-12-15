import { Icon } from './icons';
import { PRIORITIES, PRIORITY_LABELS, REPEATS, REPEAT_LABELS, isPriority, isRepeat, type Priority, type Repeat } from './todos';

interface TodoFieldsProps {
	priority: Priority;
	setPriority: (priority: Priority) => void;
	due: string | null;
	setDue: (due: string | null) => void;
	/** HH:MM or null. The time picker shows once there is a due date. */
	time: string | null;
	setTime: (time: string | null) => void;
	repeat: Repeat;
	setRepeat: (repeat: Repeat) => void;
}

/** The priority, due-date and repeat pickers shared by the new-todo form and the edit form. */
export function TodoFieldsInputs({ priority, setPriority, due, setDue, time, setTime, repeat, setRepeat }: TodoFieldsProps) {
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
			<label className={`Field Field--repeat${repeat === 'none' ? '' : ' hasValue'}`}>
				<Icon name="repeat" width={15} height={15} />
				<select
					aria-label="Repeat"
					value={repeat}
					onChange={(event) => { if (isRepeat(event.target.value)) setRepeat(event.target.value); }}
				>
					{REPEATS.map((option) => (
						<option key={option} value={option}>{REPEAT_LABELS[option]}</option>
					))}
				</select>
			</label>
		</>
	);
}
