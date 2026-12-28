import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Fragment, useState, type ReactNode } from 'react';
import { hasPlace, nights, stayOf } from '../itinerary';
import { addDays, type Step } from '../steps';
import { dayLabel, daysBetween, when } from './format';

export const ICONS = { stay: '🏨', activity: '📍', transport: '✈️' };

interface Props {
  steps: Step[];
  busy: boolean;
  readOnly: boolean;
  onSelect: (step: Step) => void;
  onHover: (id: string | undefined) => void;
  onNights: (step: Step, delta: number) => void;
  onMove: (id: string, targetId: string) => void;
  onAddActivity: (stay: Step, day: string) => void;
  onInsert: (previous?: Step, next?: Step) => void;
}

/** A stay that can be picked up by its handle, and dropped on another stay. */
function Draggable({ step, disabled, children }: { step: Step; disabled: boolean; children: (handle: ReactNode) => ReactNode }) {
  const drag = useDraggable({ id: step.id!, disabled });
  const drop = useDroppable({ id: step.id! });
  const handle = (
    <button
      ref={drag.setActivatorNodeRef}
      className="handle"
      aria-label={`Reorder ${step.title}`}
      disabled={disabled}
      {...drag.attributes}
      {...drag.listeners}
    >
      ⠿
    </button>
  );
  return (
    <div
      ref={(node) => { drag.setNodeRef(node); drop.setNodeRef(node); }}
      className={`slot${drag.isDragging ? ' dragging' : ''}${drop.isOver && !drag.isDragging ? ' over' : ''}`}
    >
      {children(handle)}
    </div>
  );
}

/** Numbers of the steps shown as their own card. The map uses the same ones. */
export function cardNumbers(steps: Step[]): Map<string, number> {
  const cards = steps.filter((s) => !stayOf(s, steps));
  return new Map(cards.map((s, n) => [s.id!, n + 1]));
}

export function Timeline({ steps, busy, readOnly, onSelect, onHover, onNights, onMove, onAddActivity, onInsert }: Props) {
  const [dragged, setDragged] = useState<Step>();
  // A small movement is needed before dragging, so a simple tap does nothing.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );
  // Steps arrive sorted by start time.
  const first = steps[0]?.start.slice(0, 10);
  const dayNumber = (date: string) => daysBetween(first, date.slice(0, 10)) + 1;
  // The departure day belongs to the next stay when you arrive there that day.
  const stayDays = (stay: Step) =>
    Array.from({ length: nights(stay) + 1 }, (_, n) => addDays(stay.start.slice(0, 10), n)).filter(
      (date) => stayOf({ ...stay, type: 'activity', start: date, end: date }, steps)?.id === stay.id,
    );
  const numbers = cardNumbers(steps);
  const cards = steps.filter((s) => numbers.has(s.id!));

  const opener = (step: Step, className: string, content: ReactNode) => (
    <button
      className={className}
      onClick={() => onSelect(step)}
      onMouseEnter={() => onHover(step.id)}
      onFocus={() => onHover(step.id)}
    >
      {content}
    </button>
  );

  const details = (step: Step) => (
    <>
      {step.location && hasPlace(step, steps) && (
        <small>{step.location}{step.lat === undefined && ' (not on the map)'}</small>
      )}
      {step.notes && <span className="excerpt">{step.notes}</span>}
      {!!step.attachments?.length && (
        <small className="chip">📎 {step.attachments.length} file{step.attachments.length > 1 && 's'}</small>
      )}
    </>
  );

  const card = (step: Step, handle?: ReactNode) => (
    <div className={`stop ${step.type}`}>
      <span className="number">{numbers.get(step.id!)}</span>
      <div className="card">
        {opener(step, 'open', (
          <>
            <strong>{ICONS[step.type]} {step.title}</strong>
            {step.type !== 'stay' && when(step) && <small>{when(step)}</small>}
            {step.type !== 'stay' && nights(step) > 0 && (
              <small>🌙 {nights(step)} night{nights(step) > 1 && 's'}</small>
            )}
            {details(step)}
          </>
        ))}
        {step.type === 'stay' && (
          <>
            <div className="nights">
              {!readOnly && (
                <button
                  aria-label={`One night less in ${step.title}`}
                  disabled={busy || nights(step) === 0}
                  onClick={() => onNights(step, -1)}
                >
                  −
                </button>
              )}
              <span aria-live="polite">🌙 {nights(step)} night{nights(step) !== 1 && 's'}</span>
              {!readOnly && (
                <button aria-label={`One night more in ${step.title}`} disabled={busy} onClick={() => onNights(step, 1)}>
                  +
                </button>
              )}
              {!readOnly && handle}
            </div>
            <ul className="days">
              {stayDays(step).map((date) => (
                <li key={date}>
                  <div className="day">
                    <h3>
                      <span>Day {dayNumber(date)}</span> {dayLabel(date)}
                      {nights(step) > 0 && date === step.end.slice(0, 10) && ' · Departure'}
                    </h3>
                    {!readOnly && (
                      <button aria-label={`Add activity on ${dayLabel(date)}`} disabled={busy} onClick={() => onAddActivity(step, date)}>
                        +
                      </button>
                    )}
                  </div>
                  <ul className="activities">
                    {steps
                      .filter((s) => s.start.slice(0, 10) === date && stayOf(s, steps)?.id === step.id)
                      .map((activity) => (
                        <li key={activity.id} className="activity">
                          {opener(activity, 'open', (
                            <>
                              <strong>{ICONS.activity} {activity.title}</strong>
                              {when(activity) && <small>{when(activity)}</small>}
                              {details(activity)}
                            </>
                          ))}
                        </li>
                      ))}
                  </ul>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );

  const insert = (previous?: Step, next?: Step) => !readOnly && (
    <li className="insert">
      <button
        aria-label={next ? `Add a step before ${next.title}` : 'Add a step at the end'}
        disabled={busy}
        onClick={() => onInsert(previous, next)}
      >
        +
      </button>
    </li>
  );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={({ active }) => setDragged(steps.find((s) => s.id === active.id))}
      onDragCancel={() => setDragged(undefined)}
      onDragEnd={({ active, over }) => {
        setDragged(undefined);
        if (over) onMove(String(active.id), String(over.id));
      }}
    >
      <ol className="timeline">
        {cards.map((step, index) => (
          <Fragment key={step.id}>
            {insert(cards[index - 1], step)}
            <li>
              {step.start.slice(0, 10) !== cards[index - 1]?.start.slice(0, 10) && (
                <h2>
                  <span>Day {dayNumber(step.start)}</span> {dayLabel(step.start.slice(0, 10))}
                </h2>
              )}
              {step.type === 'stay' ? (
                <Draggable step={step} disabled={busy || readOnly}>{(handle) => card(step, handle)}</Draggable>
              ) : (
                card(step)
              )}
            </li>
          </Fragment>
        ))}
        {cards.length > 0 && insert(cards.at(-1))}
      </ol>
      <DragOverlay>
        {dragged && <div className="card ghost">{ICONS.stay} {dragged.title} · {nights(dragged)} 🌙</div>}
      </DragOverlay>
    </DndContext>
  );
}
