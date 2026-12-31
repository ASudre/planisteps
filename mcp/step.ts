import { nights } from '../src/itinerary';
import { addDays, type Step, type StepType } from '../src/steps';

/** The fields of a step the AI may give. */
export type Fields = Partial<
  Pick<Step, 'title' | 'location' | 'notes' | 'start' | 'end' | 'startZone' | 'endZone' | 'lat' | 'lon'>
> & { type?: StepType };

function checkDate(value: string) {
  const match = value.match(/^(\d{4}-\d{2}-\d{2})(?:T([01]\d|2[0-3]):[0-5]\d)?$/);
  const time = match && Date.parse(`${match[1]}T00:00:00Z`);
  // Date.parse accepts 30 February and reads it as March.
  if (!match || Number.isNaN(time) || new Date(time!).toISOString().slice(0, 10) !== match[1]) {
    throw new Error(`Invalid date "${value}": use YYYY-MM-DD or YYYY-MM-DDTHH:mm.`);
  }
}

function checkZone(zone: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
  } catch {
    throw new Error(`Unknown time zone "${zone}".`);
  }
}

/**
 * The step to save: the fields given, over the step as it is or the defaults of a new one.
 * `steps` must be sorted.
 */
export function buildStep(fields: Fields, steps: Step[], tripZone: string, previous?: Step): Step {
  const given = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Fields;
  const type = given.type ?? previous?.type;
  const title = given.title ?? previous?.title;
  const start = given.start ?? previous?.start;
  if (!type || !title || !start) throw new Error('A new step needs a type, a title and a start.');
  if ((given.lat === undefined) !== (given.lon === undefined)) throw new Error('Give both lat and lon, or neither.');
  checkDate(start);

  // Becoming a stay drops the times.
  const becomesStay = type === 'stay' && previous && previous.type !== 'stay';
  const from = becomesStay && given.start === undefined ? start.slice(0, 10) : start;

  let end = given.end;
  if (end === undefined && previous) {
    if (given.start !== undefined && from.length !== previous.start.length) {
      throw new Error('Give the end too when adding or removing the time.');
    }
    // A step that is moved keeps its number of nights, and its time of day.
    end = given.start === undefined ? previous.end : addDays(from.slice(0, 10), nights(previous)) + previous.end.slice(10);
    if (becomesStay) end = end.slice(0, 10) > from.slice(0, 10) ? end.slice(0, 10) : addDays(from.slice(0, 10), 1);
  }
  end ??= type === 'stay' ? addDays(from.slice(0, 10), 1) : from;
  checkDate(end);
  if (from.length !== end.length) throw new Error('Start and end must both have a time, or neither.');
  const allDay = from.length === 10;
  if (type === 'stay' && !allDay) throw new Error('A stay has dates only, no time.');

  const zoneBefore = [...steps].reverse().find((s) => s.start.slice(0, 10) <= from.slice(0, 10))?.endZone;
  const startZone = given.startZone ?? previous?.startZone ?? zoneBefore ?? tripZone;
  const endZone = given.endZone ?? previous?.endZone ?? startZone;
  checkZone(startZone);
  checkZone(endZone);
  // Across two time zones the wall times can legitimately go "backwards".
  if ((allDay || startZone === endZone) && end < from) throw new Error('The end is before the start.');

  // A new location loses the old position, to be looked up again.
  const relocated = given.location !== undefined && given.location !== previous?.location;
  return {
    ...previous,
    type,
    title,
    location: given.location ?? previous?.location ?? '',
    notes: given.notes ?? previous?.notes ?? '',
    allDay,
    start: from,
    end,
    startZone,
    endZone,
    lat: given.lat ?? (relocated ? undefined : previous?.lat),
    lon: given.lon ?? (relocated ? undefined : previous?.lon),
  };
}
