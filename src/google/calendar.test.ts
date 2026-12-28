import { afterEach, describe, expect, it, vi } from 'vitest';
import { calendarClient, type Trip } from './calendar';

const trip: Trip = { id: 'a@group.calendar.google.com', name: 'Japan', timeZone: 'UTC', isOwner: true, canEdit: true };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const stub = (...responses: Response[]) => {
  const fetch = vi.fn();
  responses.forEach((r) => fetch.mockResolvedValueOnce(r));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

afterEach(() => vi.unstubAllGlobals());

describe('calendar client', () => {
  it('lists your own and shared trip calendars, across pages', async () => {
    stub(
      json({ items: [{ id: '1', summary: 'Work' }], nextPageToken: 'p2' }),
      json({
        items: [
          { id: '2', summary: 'Japan', description: '[planisteps]', accessRole: 'owner' },
          { id: '3', summary: 'Theirs', description: '[planisteps]', accessRole: 'writer' },
        ],
      }),
    );
    expect(await calendarClient('t').listTrips()).toMatchObject([
      { id: '2', isOwner: true, canEdit: true },
      { id: '3', isOwner: false, canEdit: true },
    ]);
  });

  it('guards updates with the etag and reports conflicts', async () => {
    const fetch = stub(json({}, 412));
    const step = {
      id: 'e1', etag: '"v1"', type: 'activity' as const, title: 'x', location: '', notes: '',
      allDay: true, start: '2027-04-01', end: '2027-04-01', startZone: 'UTC', endZone: 'UTC',
    };
    await expect(calendarClient('t').saveStep(trip, step)).rejects.toMatchObject({ status: 412 });
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'PATCH', headers: { 'If-Match': '"v1"' } });
  });

  it('creates a step with no place without sending any null', async () => {
    const fetch = stub(json({}));
    await calendarClient('t').saveStep(trip, {
      type: 'transport', title: 'Flight', location: '', notes: '',
      allDay: true, start: '2027-04-01', end: '2027-04-01', startZone: 'UTC', endZone: 'UTC',
    });
    const { body } = fetch.mock.calls[0][1];
    expect(body).not.toContain('null');
    expect(JSON.parse(body).extendedProperties).toEqual({ shared: { type: 'transport' } });
  });
});
