import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { TodoItem, type TodoItemHandlers } from './todo-item';
import type { Todo } from './todos';

interface TodoListProps extends TodoItemHandlers {
	todos: Todo[];
	/** Today's local date (YYYY-MM-DD). */
	today: string;
	/** False while the list is sorted: dragging would not match the saved order. */
	canReorder: boolean;
	/** Selection mode, the selected ids, and how to select or unselect one. */
	selecting: boolean;
	selected: ReadonlySet<string>;
	select: (id: string) => void;
	/** Shown when `todos` is empty, e.g. because the filter hides every todo. */
	emptyMessage: string | null;
	/** Move a todo to where `targetId` is now. */
	move: (id: string, targetId: string) => void;
	announce: (message: string) => void;
}

interface Drag {
	id: string;
	from: number;
	to: number;
	startY: number;
	dy: number;
	/** Row midpoints and heights, measured when the drag started. */
	mids: number[];
	height: number;
	/** The visible ids when the drag started: `from`, `to` and `mids` index into this order. */
	ids: string;
}

const idsOf = (todos: Todo[]) => todos.map((todo) => todo.id).join('\n');

/** Where a row dragged from `from`, whose centre is now at `centre`, would land. */
function dropIndex(mids: number[], from: number, centre: number): number {
	let to = from;
	while (to + 1 < mids.length && (mids[to + 1] ?? Infinity) < centre) to++;
	while (to - 1 >= 0 && (mids[to - 1] ?? -Infinity) > centre) to--;
	return to;
}

/** How far row `index` shifts to make room while a row is dragged. */
function offsetFor(drag: Drag | null, index: number): number {
	if (!drag) return 0;
	if (index === drag.from) return drag.dy;
	if (drag.from < index && index <= drag.to) return -drag.height;
	if (drag.to <= index && index < drag.from) return drag.height;
	return 0;
}

export const TodoList = memo(function TodoList({ todos, today, canReorder, selecting, selected, select, emptyMessage, remove, handleStatus, editTodo, handleSave, toggleSubtask, reschedule, skip, focusNewTodo, move, announce }: TodoListProps) {
	const listRef = useRef<HTMLUListElement>(null);
	// The drag lives in a ref, read by the pointer handlers, and is mirrored to state for rendering.
	const dragRef = useRef<Drag | null>(null);
	const [drag, setDragState] = useState<Drag | null>(null);
	const setDrag = useCallback((next: Drag | null) => {
		dragRef.current = next;
		setDragState(next);
	}, []);
	// The latest values for the stable callbacks below, which memo'd rows receive.
	const latest = useRef({ todos, move, announce });
	useLayoutEffect(() => {
		latest.current = { todos, move, announce };
	});
	// After a keyboard move, React may re-insert the moved row, which can drop focus: put it back.
	const refocus = useRef<HTMLElement | null>(null);
	useLayoutEffect(() => {
		const element = refocus.current;
		if (element === null) return;
		refocus.current = null;
		if (element.isConnected && document.activeElement !== element) element.focus();
	}, [todos]);

	// Another tab can change the list mid-drag. The drag's indices and measurements then point
	// at the wrong rows, so cancel it rather than drop the todo next to the wrong neighbour.
	useLayoutEffect(() => {
		const current = dragRef.current;
		if (current && current.ids !== idsOf(todos)) {
			setDrag(null);
			latest.current.announce('Reorder cancelled because the list changed.');
		}
	}, [todos, setDrag]);

	const position = (id: string, list: Todo[]) => {
		const index = list.findIndex((todo) => todo.id === id);
		return `${String(index + 1)} of ${String(list.length)}`;
	};

	const moveBy = useCallback((id: string, step: -1 | 1) => {
		const { todos: visible, move: moveTodo, announce: say } = latest.current;
		const index = visible.findIndex((todo) => todo.id === id);
		const target = visible[index + step];
		const todo = visible[index];
		if (!target || !todo) return;
		refocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		moveTodo(id, target.id);
		const next = [...visible];
		next.splice(index, 1);
		next.splice(index + step, 0, todo);
		say(`Moved "${todo.text}" to position ${position(id, next)}.`);
	}, []);

	const dragStart = useCallback((id: string, clientY: number) => {
		const rows = Array.from(listRef.current?.children ?? []);
		const rects = rows.map((row) => row.getBoundingClientRect());
		const from = latest.current.todos.findIndex((todo) => todo.id === id);
		const rect = rects[from];
		if (from === -1 || !rect) return;
		setDrag({ id, from, to: from, startY: clientY, dy: 0, mids: rects.map((r) => r.top + r.height / 2), height: rect.height, ids: idsOf(latest.current.todos) });
	}, [setDrag]);

	const dragMove = useCallback((clientY: number) => {
		const current = dragRef.current;
		if (!current) return;
		const dy = clientY - current.startY;
		const centre = (current.mids[current.from] ?? 0) + dy;
		setDrag({ ...current, dy, to: dropIndex(current.mids, current.from, centre) });
	}, [setDrag]);

	const dragEnd = useCallback((commit: boolean) => {
		const current = dragRef.current;
		const { todos: visible, move: moveTodo, announce: say } = latest.current;
		setDrag(null);
		if (!commit || !current || current.to === current.from || current.ids !== idsOf(visible)) return;
		const target = visible[current.to];
		const todo = visible[current.from];
		if (!target || !todo) return;
		moveTodo(current.id, target.id);
		say(`Moved "${todo.text}" to position ${String(current.to + 1)} of ${String(visible.length)}.`);
	}, [setDrag]);

	return (
		<>
			<ul ref={listRef} className={`TodoList${drag ? ' isReordering' : ''}`}>
				{todos.map((todo, index) => (
					<TodoItem
						key={todo.id}
						todo={todo}
						today={today}
						canReorder={canReorder && !selecting}
						selecting={selecting}
						selected={selected.has(todo.id)}
						select={select}
						remove={remove}
						handleStatus={handleStatus}
						editTodo={editTodo}
						handleSave={handleSave}
						reschedule={reschedule}
						skip={skip}
						toggleSubtask={toggleSubtask}
						focusNewTodo={focusNewTodo}
						moveBy={moveBy}
						dragStart={dragStart}
						dragMove={dragMove}
						dragEnd={dragEnd}
						offset={offsetFor(drag, index)}
						isDragging={drag?.id === todo.id}
					/>
				))}
			</ul>
			{todos.length === 0 && emptyMessage && <p className="TodoEmpty">{emptyMessage}</p>}
		</>
	);
});
