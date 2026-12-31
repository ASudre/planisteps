import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, expect, test, vi } from 'vitest';
import { createServer } from './tools';

afterEach(() => {
  vi.unstubAllGlobals();
  events = [event];
});

const calendar = { id: 'trip', summary: 'Japan', timeZone: 'Asia/Tokyo', description: '[planisteps]' };
const event = {
  id: 'a',
  etag: '"1"',
  summary: '🏨 Hotel',
  start: { date: '2027-04-01' },
  end: { date: '2027-04-04' },
  extendedProperties: { shared: { type: 'stay', lat: '35', lon: '139' } },
};

const later = {
  id: 'b',
  etag: '"2"',
  summary: '📸 Temple',
  start: { date: '2027-04-05' },
  end: { date: '2027-04-06' },
  extendedProperties: { shared: { type: 'activity' } },
};
let events: object[] = [event];
let sent: { method: string; url: string; body?: any }[] = [];

async function call(name: string, args: Record<string, unknown> = {}) {
  sent = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (init.method) {
      sent.push({ method: init.method, url, body: init.body && JSON.parse(init.body as string) });
      return Response.json({ id: 'new' });
    }
    return Response.json({ items: url.includes('calendarList') ? [calendar, { id: 'other' }] : events });
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(async () => 'token').connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  const result: any = await client.callTool({ name, arguments: args });
  return { isError: result.isError, text: result.content[0].text as string };
}

test('lists only the trips', async () => {
  const { text } = await call('list_trips');
  expect(JSON.parse(text)).toEqual([{ id: 'trip', name: 'Japan', timeZone: 'Asia/Tokyo', canEdit: true }]);
});

test('gives the steps of a trip', async () => {
  const [step] = JSON.parse((await call('get_trip', { tripId: 'trip' })).text).steps;
  expect(step).toMatchObject({ type: 'stay', title: 'Hotel', start: '2027-04-01', end: '2027-04-03', lat: 35 });
  expect(step).not.toHaveProperty('etag');
});

test('refuses an unknown trip', async () => {
  const result = await call('get_trip', { tripId: 'nope' });
  expect(result.isError).toBe(true);
});

test('moves what follows when a stay gets longer', async () => {
  events = [event, later];
  const { text } = await call('change_nights', { tripId: 'trip', stepId: 'a', delta: 1 });
  expect(JSON.parse(text).moved.map((s: any) => [s.id, s.start])).toEqual([
    ['a', '2027-04-01'],
    ['b', '2027-04-06'],
  ]);
  expect(sent.map((r) => r.method)).toEqual(['PATCH', 'PATCH']);
});

test('adds a transport and moves what would start before the arrival', async () => {
  events = [later];
  const { text } = await call('save_step', {
    tripId: 'trip', type: 'transport', title: 'Flight', start: '2027-04-04', end: '2027-04-06',
  });
  expect(JSON.parse(text)).toMatchObject({ saved: { id: 'new' }, moved: [{ id: 'b', start: '2027-04-06' }] });
  expect(sent[0]).toMatchObject({ method: 'POST', body: { summary: '✈️ Flight' } });
});

test('deletes a step and says what it was', async () => {
  const { text } = await call('delete_step', { tripId: 'trip', stepId: 'a' });
  expect(JSON.parse(text).deleted.title).toBe('Hotel');
  expect(sent).toMatchObject([{ method: 'DELETE' }]);
});

test('writes nothing when the step is unknown', async () => {
  const result = await call('delete_step', { tripId: 'trip', stepId: 'zzz' });
  expect(result.isError).toBe(true);
  expect(sent).toEqual([]);
});
