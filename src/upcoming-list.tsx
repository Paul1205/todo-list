import { memo, type ComponentProps } from 'react';
import { TodoList } from './todo-list';
import { dateFromISO, dayHeading } from './dates';
import { groupByDay, type Todo } from './todos';

type ListProps = Omit<ComponentProps<typeof TodoList>, 'todos' | 'canReorder' | 'emptyMessage'>;

interface UpcomingListProps extends ListProps {
	todos: Todo[];
	emptyMessage: string;
}

/** The Upcoming view: what is overdue, then each day of the coming week, under its own heading. */
export const UpcomingList = memo(function UpcomingList({ todos, emptyMessage, today, ...list }: UpcomingListProps) {
	const groups = groupByDay(todos, today);
	if (groups.length === 0) return <p className="TodoEmpty">{emptyMessage}</p>;
	return (
		<>
			{groups.map((group) => {
				const id = `day-${group.date ?? 'overdue'}`;
				const heading = group.date === null ? 'Overdue' : dayHeading(group.date, dateFromISO(today));
				return (
					<section key={id} className={`DayGroup${group.date === null ? ' DayGroup--overdue' : ''}`} aria-labelledby={id}>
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
