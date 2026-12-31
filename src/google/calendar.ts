import { requester } from './request';
import { sortSteps } from '../itinerary';
import { fromEvent, toEvent, type CalendarEvent, type Step } from '../steps';

const API = 'https://www.googleapis.com/calendar/v3';
/** Written in the calendar description: tells trips apart from your other calendars. */
export const TRIP_MARKER = '[planisteps]';

export interface Trip {
  id: string;
  name: string;
  timeZone: string;
  isOwner: boolean;
  canEdit: boolean;
  /** Drive folder for the attachments, created when first needed. */
  folderId?: string;
}

/** One entry of a calendar's sharing list. */
export interface Access {
  id: string;
  email: string;
  role: string;
}

export function calendarClient(token: string) {
  const request = requester(token);
  const call = (path: string, init?: RequestInit) => request(`${API}${path}`, init);

  async function listAll(path: string, query: Record<string, string> = {}): Promise<any[]> {
    const items: any[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({ ...query, ...(pageToken && { pageToken }) });
      const page = await call(`${path}?${params}`);
      items.push(...(page.items ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return items;
  }

  const events = (tripId: string) => `/calendars/${encodeURIComponent(tripId)}/events`;
  const toTrip = (c: any): Trip => ({
    id: c.id,
    name: c.summary,
    timeZone: c.timeZone,
    // A calendar that was just created has no role yet: it is yours.
    isOwner: (c.accessRole ?? 'owner') === 'owner',
    canEdit: ['owner', 'writer'].includes(c.accessRole ?? 'owner'),
    folderId: c.description?.match(/folder=([\w-]+)/)?.[1],
  });

  return {
    async listTrips(): Promise<Trip[]> {
      const calendars = await listAll('/users/me/calendarList');
      return calendars.filter((c) => c.description?.includes(TRIP_MARKER)).map(toTrip);
    },

    async createTrip(name: string, timeZone: string): Promise<Trip> {
      const body = JSON.stringify({ summary: name, timeZone, description: TRIP_MARKER });
      return toTrip(await call('/calendars', { method: 'POST', body }));
    },

    async setFolder(trip: Trip, folderId: string): Promise<Trip> {
      const body = JSON.stringify({ description: `${TRIP_MARKER} folder=${folderId}` });
      await call(`/calendars/${encodeURIComponent(trip.id)}`, { method: 'PATCH', body });
      return { ...trip, folderId };
    },

    async updateTrip(trip: Trip, changes: { name: string; timeZone: string }): Promise<Trip> {
      const body = JSON.stringify({ summary: changes.name, timeZone: changes.timeZone });
      await call(`/calendars/${encodeURIComponent(trip.id)}`, { method: 'PATCH', body });
      return { ...trip, ...changes };
    },

    /** Deletes the calendar and all its events, for everyone. Owner only. */
    async deleteTrip(trip: Trip): Promise<void> {
      await call(`/calendars/${encodeURIComponent(trip.id)}`, { method: 'DELETE' });
    },

    /** Removes a calendar shared with you from your list. The trip itself is untouched. */
    async leaveTrip(trip: Trip): Promise<void> {
      await call(`/users/me/calendarList/${encodeURIComponent(trip.id)}`, { method: 'DELETE' });
    },

    /** Everyone with access to the calendar, except its owner. */
    async listAccess(trip: Trip): Promise<Access[]> {
      const rules = await listAll(`/calendars/${encodeURIComponent(trip.id)}/acl`);
      return rules
        .filter((r) => r.role !== 'owner' && r.role !== 'none')
        .map((r) => ({ id: r.id, role: r.role, email: r.scope.value ?? 'Anyone (public)' }));
    },

    /** Google emails them a link to add the calendar. Inviting again changes the role. */
    async invite(trip: Trip, email: string, role: 'writer' | 'reader'): Promise<void> {
      const body = JSON.stringify({ role, scope: { type: 'user', value: email } });
      await call(`/calendars/${encodeURIComponent(trip.id)}/acl`, { method: 'POST', body });
    },

    async removeAccess(trip: Trip, ruleId: string): Promise<void> {
      await call(`/calendars/${encodeURIComponent(trip.id)}/acl/${encodeURIComponent(ruleId)}`, { method: 'DELETE' });
    },

    /** Adds a calendar shared with you to your list, so it shows up as a trip. */
    async join(tripId: string): Promise<void> {
      await call('/users/me/calendarList', { method: 'POST', body: JSON.stringify({ id: tripId }) });
    },

    async listSteps(trip: Trip): Promise<Step[]> {
      const items: CalendarEvent[] = await listAll(events(trip.id), {
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '2500',
      });
      return sortSteps(items.map((e) => fromEvent(e, trip.timeZone)));
    },

    /** Returns the ID of the event. */
    async saveStep(trip: Trip, step: Step): Promise<string> {
      const event = toEvent(step);
      if (!step.id) {
        // Nulls only clear a field in a PATCH: a new event with a null property is refused as "Required".
        const body = JSON.stringify(event, (_, value) => (value === null ? undefined : value));
        const created = await call(`${events(trip.id)}?supportsAttachments=true`, { method: 'POST', body });
        return created?.id;
      }
      await call(`${events(trip.id)}/${step.id}?supportsAttachments=true`, {
        method: 'PATCH',
        body: JSON.stringify(event),
        headers: step.etag ? { 'If-Match': step.etag } : {},
      });
      return step.id;
    },

    /** Changes the dates only, leaving the rest of the event as it is. */
    async moveStep(trip: Trip, step: Step): Promise<void> {
      const { start, end } = toEvent(step);
      await call(`${events(trip.id)}/${step.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ start, end }),
        headers: step.etag ? { 'If-Match': step.etag } : {},
      });
    },

    async deleteStep(trip: Trip, step: Step): Promise<void> {
      await call(`${events(trip.id)}/${step.id}`, {
        method: 'DELETE',
        headers: step.etag ? { 'If-Match': step.etag } : {},
      });
    },
  };
}
