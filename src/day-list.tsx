import { memo, type ComponentProps } from 'react';
import { TodoList } from './todo-list';
import { dateFromISO, dayHeading } from './dates';
import { groupByDay, groupByDone, type DayGroup, type Todo } from './todos';

type ListProps = Omit<ComponentProps<typeof TodoList>, 'todos' | 'canReorder' | 'emptyMessage'>;

interface DayListProps extends ListProps {
	todos: Todo[];
	emptyMessage: string;
	/** upcoming: by due date, overdue first. done: by the day they were done, latest first. */
	by: 'upcoming' | 'done';
}

/**
 * A list split into days, each under its own heading: the Upcoming view (what is overdue, then
 * each day of the coming week) and the Completed view (what was done each day).
 */
export const DayList = memo(function DayList({ todos, emptyMessage, today, by, ...list }: DayListProps) {
	const groups: DayGroup[] = by === 'upcoming' ? groupByDay(todos, today) : groupByDone(todos);
	if (groups.length === 0) return <p className="TodoEmpty">{emptyMessage}</p>;
	const undated = by === 'upcoming' ? 'Overdue' : 'Earlier';
	return (
		<>
			{groups.map((group) => {
				const id = `day-${by}-${group.date ?? 'none'}`;
				const heading = group.date === null ? undated : dayHeading(group.date, dateFromISO(today));
				return (
					<section key={id} className={`DayGroup${group.date === null && by === 'upcoming' ? ' DayGroup--overdue' : ''}`} aria-labelledby={id}>
						<h2 className="DayGroup-title" id={id}>
							{heading}
							<span className="DayGroup-count" aria-hidden="true">{group.todos.length}</span>
							<span className="sr-only">, {group.todos.length} {group.todos.length === 1 ? 'todo' : 'todos'}</span>
						</h2>
						{/* The days come from the dates, so dragging between them would mean nothing. */}
						<TodoList {...list} todos={group.todos} today={today} canReorder={false} emptyMessage={null} />
					</section>
				);
			})}
		</>
	);
});
