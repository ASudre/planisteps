export type StepType = 'stay' | 'activity' | 'transport';

export const ICONS: Record<StepType, string> = { stay: '🏨', activity: '📸', transport: '✈️' };
/** The icon written before the title in Google Calendar. The variation selector may be dropped. */
const ICON_PREFIX = /^(?:🏨|📸|✈)\uFE0F?\s*/u;

export interface Attachment {
  fileUrl: string;
  title?: string;
  mimeType?: string;
}

export interface Step {
  id?: string;
  etag?: string;
  type: StepType;
  title: string;
  location: string;
  notes: string;
  allDay: boolean;
  /** Local wall time: "YYYY-MM-DD" if all day, otherwise "YYYY-MM-DDTHH:mm". */
  start: string;
  /** Same format. For all-day steps this is the last day, included. */
  end: string;
  startZone: string;
  endZone: string;
  attachments?: Attachment[];
  lat?: number;
  lon?: number;
}

export interface CalendarTime {
  date?: string | null;
  dateTime?: string | null;
  timeZone?: string | null;
}

export interface CalendarEvent {
  id?: string;
  etag?: string;
  status?: string;
  summary?: string;
  location?: string;
  description?: string;
  attachments?: Attachment[];
  start: CalendarTime;
  end: CalendarTime;
  extendedProperties?: { shared?: Record<string, string | null> };
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Wall time of an instant as seen in the given time zone. */
function toLocal(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export function fromEvent(event: CalendarEvent, fallbackZone: string): Step {
  const { type, lat, lon } = event.extendedProperties?.shared ?? {};
  const timed = !event.start.date;
  // A stay is only dates and nights: times set on one are dropped at its next save.
  const allDay = !timed || type === 'stay';
  const startZone = event.start.timeZone ?? fallbackZone;
  const endZone = event.end.timeZone ?? startZone;
  const position = lat && lon ? { lat: Number(lat), lon: Number(lon) } : {};
  const cut = (value: string) => (allDay ? value.slice(0, 10) : value);
  const kind: StepType = type === 'stay' || type === 'transport' ? type : 'activity';
  return {
    id: event.id,
    etag: event.etag,
    type: kind,
    title: event.summary?.replace(ICON_PREFIX, '') || '(untitled)',
    location: event.location ?? '',
    notes: event.description ?? '',
    allDay,
    start: timed ? cut(toLocal(event.start.dateTime!, startZone)) : event.start.date!,
    end: timed ? cut(toLocal(event.end.dateTime!, endZone)) : addDays(event.end.date!, -1),
    startZone,
    endZone,
    attachments: event.attachments ?? [],
    ...position,
  };
}

export function toEvent(step: Step): CalendarEvent {
  // Explicit nulls clear the other format when a PATCH switches between all-day and timed.
  const time = (value: string, zone: string): CalendarTime =>
    step.allDay
      ? { date: value, dateTime: null, timeZone: null }
      : { date: null, dateTime: `${value}:00`, timeZone: zone };
  return {
    summary: `${ICONS[step.type]} ${step.title}`,
    location: step.location,
    description: step.notes,
    attachments: step.attachments ?? [],
    start: time(step.start, step.startZone),
    end: time(step.allDay ? addDays(step.end, 1) : step.end, step.endZone),
    // null removes a previous position when the location changes.
    extendedProperties: {
      shared: { type: step.type, lat: step.lat?.toString() ?? null, lon: step.lon?.toString() ?? null },
    },
  };
}
