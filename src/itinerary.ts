import { addDays, type Step } from './steps';

const day = (value: string) => value.slice(0, 10);
const shift = (value: string, days: number) => addDays(day(value), days) + value.slice(10);

const daysFrom = (from: string, to: string) =>
  Math.round((Date.parse(day(to)) - Date.parse(day(from))) / 86_400_000);

export const nights = (step: Step) => daysFrom(step.start, step.end);

/**
 * Adds or removes nights to a stay, and moves everything that comes after it by as many days.
 * `steps` must be sorted by start. Returns only the steps that change, the stay first.
 */
export function changeNights(steps: Step[], id: string, delta: number): Step[] {
  const index = steps.findIndex((s) => s.id === id);
  const stay = steps[index];
  if (!stay || nights(stay) + delta < 0) return [];
  const arrival = day(stay.start);
  const departure = day(stay.end);
  const following = steps.filter((s, i) => {
    if (i === index) return false;
    if (s.type === 'stay') return i > index && day(s.start) >= arrival;
    // With no night yet, what happens on the arrival day belongs to this stay.
    return day(s.start) >= departure && day(s.start) > arrival;
  });
  return [
    { ...stay, end: shift(stay.end, delta) },
    ...following.map((s) => ({ ...s, start: shift(s.start, delta), end: shift(s.end, delta) })),
  ];
}

/**
 * When a transport is saved: moves what follows so that nothing begins before you arrive,
 * or brings it back when you now arrive earlier. `previous` is the transport before the change.
 * `steps` must be sorted. Returns only the other steps that change.
 */
export function followArrival(steps: Step[], transport: Step, previous?: Step): Step[] {
  if (transport.type !== 'transport') return [];
  const departure = day(transport.start);
  const arrival = day(transport.end);
  const others = steps.filter((s) => s.id !== transport.id);
  // A stop without a night, or an earlier transport of the same day, comes before this one.
  const comesAfter = (s: Step) => {
    if (day(s.start) !== departure) return day(s.start) > departure;
    if (s.type === 'stay') return nights(s) > 0;
    return s.type === 'activity' || s.start > transport.start;
  };
  const following = others.filter((s) => comesAfter(stayOf(s, others) ?? s));
  const next = following.map((s) => day(s.start)).sort()[0];
  if (!next) return [];

  // Only a change of the arrival alone brings steps back: free days are left as they are.
  const was = previous && day(previous.start) === departure ? day(previous.end) : departure;
  let delta = 0;
  if (next < arrival) delta = daysFrom(next, arrival);
  else if (arrival < was && next === was) delta = daysFrom(was, arrival);
  return delta ? following.map((s) => ({ ...s, start: shift(s.start, delta), end: shift(s.end, delta) })) : [];
}

/**
 * The day proposed for a new step: the day after the previous card starts, or the day you leave it
 * when it lasts longer. Inserted before another card, never later than that one.
 */
export function insertDay(previous?: Step, next?: Step): string | undefined {
  if (!previous) return next && day(next.start);
  // A stop without a night sorts before transport: stay on the earlier day to keep the order.
  if (next?.type === 'stay' && nights(next) === 0 && day(previous.end) < day(next.start)) return day(previous.end);
  const following = [addDays(day(previous.start), 1), day(previous.end)].sort()[1];
  return next && day(next.start) < following ? day(next.start) : following;
}

/**
 * By day. On a same day: stops without a night, then transport, then the rest,
 * so that you travel before you arrive.
 */
export function sortSteps(steps: Step[]): Step[] {
  const rank = (s: Step) => (s.type === 'stay' && nights(s) === 0 ? 0 : s.type === 'transport' ? 1 : 2);
  return [...steps].sort((a, b) => day(a.start).localeCompare(day(b.start)) || rank(a) - rank(b));
}

/**
 * The stay an activity belongs to: the latest one covering its day, departure day included.
 * On a changeover day that is the stay you arrive at. Transport belongs to none, and neither
 * does an activity with nights: it has its own card.
 */
export function stayOf(step: Step, steps: Step[]): Step | undefined {
  if (step.type !== 'activity' || nights(step) > 0) return undefined;
  return [...steps]
    .reverse()
    .find((s) => s.type === 'stay' && day(step.start) >= day(s.start) && day(step.start) <= day(s.end));
}

/**
 * A transport links two cards, so it has no place of its own. Except when it opens the trip,
 * where it says where you come from, or closes it, where it says where you go.
 * `steps` must be sorted.
 */
export function transportEnd(step: Step, steps: Step[]): 'from' | 'to' | undefined {
  if (step.type !== 'transport') return undefined;
  const cards = steps.filter((s) => !stayOf(s, steps));
  if (cards[0]?.id === step.id) return 'from';
  if (cards.at(-1)?.id === step.id) return 'to';
  return undefined;
}

export const hasPlace = (step: Step, steps: Step[]) => step.type !== 'transport' || !!transportEnd(step, steps);

/**
 * Moves a stay to the position of another and recalculates the arrival dates.
 * Each stay keeps its nights, and its activities move with it. Transport never moves.
 * `steps` must be sorted. Returns only the steps that change.
 */
export function moveStay(steps: Step[], id: string, targetId: string): Step[] {
  const stays = steps.filter((s) => s.type === 'stay');
  const from = stays.findIndex((s) => s.id === id);
  const to = stays.findIndex((s) => s.id === targetId);
  if (from < 0 || to < 0 || from === to) return [];

  const order = [...stays];
  order.splice(to, 0, ...order.splice(from, 1));
  // Free days (or overlaps) between stays remain at the same position in the trip.
  const gaps = stays.map((s, n) => (n ? daysFrom(stays[n - 1].end, s.start) : 0));
  const offsets = new Map<string, number>();
  let arrival = day(stays[0].start);
  order.forEach((stay, n) => {
    if (n) arrival = addDays(arrival, nights(order[n - 1]) + gaps[n]);
    offsets.set(stay.id!, daysFrom(stay.start, arrival));
  });

  return steps.flatMap((step) => {
    if (step.type === 'transport') return [];
    // An activity of several days still moves with the stay it starts in.
    const owner = step.type === 'stay' ? step : stayOf({ ...step, end: step.start }, steps);
    const offset = owner && offsets.get(owner.id!);
    return offset ? [{ ...step, start: shift(step.start, offset), end: shift(step.end, offset) }] : [];
  });
}
