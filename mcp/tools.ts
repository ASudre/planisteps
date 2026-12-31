import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { calendarClient, type Trip } from '../src/google/calendar';
import { findPlaces, locate } from '../src/geo';
import { changeNights, followArrival, moveStay } from '../src/itinerary';
import type { Step } from '../src/steps';
import { buildStep } from './step';

const reply = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] });

type Client = ReturnType<typeof calendarClient>;

/** OpenStreetMap asks programs to name themselves, and to search at most once a second. */
let lastSearch = 0;
async function search(query: string) {
  await new Promise((resolve) => setTimeout(resolve, lastSearch + 1000 - Date.now()));
  lastSearch = Date.now();
  return findPlaces(query, { 'User-Agent': 'Planisteps' });
}

/** Changes run one after the other: each one starts from the dates left by the previous one. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(change: () => Promise<T>): Promise<T> {
  const result = queue.then(change);
  queue = result.catch(() => {});
  return result;
}

const summary = ({ id, title, start, end }: Step) => ({ id, title, start, end });

async function moveAll(client: Client, trip: Trip, moved: Step[]) {
  for (const [done, step] of moved.entries()) {
    try {
      await client.moveStep(trip, step);
    } catch (error) {
      throw new Error(
        `Only ${done} of ${moved.length} steps were moved (${(error as Error).message}). Check the dates with get_trip.`,
      );
    }
  }
  return moved.map(summary);
}

/** What the AI needs to read a step: the version tag and the files stay out. */
const FORMAT = `Each step is a "stay" (start is the arrival day, end the departure day), an "activity" or a
"transport". Times are local to startZone and endZone. For all-day steps, end is the last day, included.
lat and lon are the position on the map.`;

export function createServer(accessToken: () => Promise<string>): McpServer {
  const server = new McpServer({ name: 'planisteps', version: '0.1.0' });
  const connect = async () => calendarClient(await accessToken());

  /** The trip and its steps as they are now. */
  async function open(tripId: string) {
    const client = await connect();
    const trip = (await client.listTrips()).find((t) => t.id === tripId);
    if (!trip) throw new Error('Unknown trip: use an ID from list_trips.');
    return { client, trip, steps: await client.listSteps(trip) };
  }

  function find(steps: Step[], id: string): Step {
    const step = steps.find((s) => s.id === id);
    if (!step) throw new Error('Unknown step: use an ID from get_trip.');
    return step;
  }

  const tripId = z.string().describe('From list_trips');
  const stepId = z.string().describe('From get_trip');

  server.registerTool(
    'list_trips',
    { description: 'The trips, with their ID, name and time zone', annotations: { readOnlyHint: true } },
    async () => {
      const trips = await (await connect()).listTrips();
      return reply(trips.map(({ id, name, timeZone, canEdit }) => ({ id, name, timeZone, canEdit })));
    },
  );

  server.registerTool(
    'get_trip',
    {
      description: `All the steps of a trip, in order. ${FORMAT}`,
      inputSchema: z.object({ tripId }),
      annotations: { readOnlyHint: true },
    },
    async ({ tripId }) => {
      const { trip, steps } = await open(tripId);
      return reply({
        name: trip.name,
        timeZone: trip.timeZone,
        steps: steps.map(({ etag, attachments, ...step }) => ({
          ...step,
          files: attachments?.map((a) => a.title),
        })),
      });
    },
  );

  server.registerTool(
    'save_step',
    {
      description: `Adds a step (no stepId: type, title and start are required) or changes one (only the fields
given). The position is looked up from the location. When a transport is saved, what follows moves so that
nothing begins before the arrival. Changing the dates of a stay moves nothing else: use change_nights.
${FORMAT}`,
      inputSchema: z.object({
        tripId,
        stepId: stepId.optional(),
        type: z.enum(['stay', 'activity', 'transport']).optional(),
        title: z.string().min(1).optional(),
        location: z.string().optional().describe('Place or address to show on the map'),
        notes: z.string().optional().describe('Replaces the notes'),
        start: z.string().optional().describe('YYYY-MM-DD, or YYYY-MM-DDTHH:mm for a time (not for stays)'),
        end: z.string().optional().describe('Same format as start'),
        startZone: z.string().optional().describe('IANA time zone, such as Asia/Tokyo'),
        endZone: z.string().optional(),
        lat: z.number().min(-90).max(90).optional(),
        lon: z.number().min(-180).max(180).optional(),
      }),
    },
    ({ tripId, stepId, ...fields }) =>
      inTurn(async () => {
        const { client, trip, steps } = await open(tripId);
        const previous = stepId ? find(steps, stepId) : undefined;
        const step = await locate(buildStep(fields, steps, trip.timeZone, previous), search);
        const id = await client.saveStep(trip, step);
        let moved;
        try {
          moved = await moveAll(client, trip, followArrival(steps, { ...step, id }, previous));
        } catch (error) {
          // Saying it failed would get a new step created twice.
          throw new Error(`The step was saved with ID ${id}, do not save it again. ${(error as Error).message}`);
        }
        return reply({
          saved: { ...summary(step), id },
          ...(step.location && step.lat === undefined && { warning: 'Location not found: not on the map.' }),
          moved,
        });
      }),
  );

  server.registerTool(
    'change_nights',
    {
      description: 'Adds (or removes, if negative) nights to a stay and moves everything after it by as many days',
      inputSchema: z.object({ tripId, stepId, delta: z.number().int().describe('Nights to add') }),
    },
    ({ tripId, stepId, delta }) =>
      inTurn(async () => {
        const { client, trip, steps } = await open(tripId);
        if (find(steps, stepId).type !== 'stay') throw new Error('Only a stay has its nights changed this way.');
        const moved = changeNights(steps, stepId, delta);
        if (!moved.length) throw new Error('A stay cannot have less than 0 nights.');
        return reply({ moved: await moveAll(client, trip, moved) });
      }),
  );

  server.registerTool(
    'move_stay',
    {
      description: `Moves a stay to the position of another one in the order of the trip. Each stay keeps its
nights and activities, arrival dates are recalculated. Transport does not move: check it afterwards.`,
      inputSchema: z.object({ tripId, stepId, targetStepId: z.string().describe('The stay whose position it takes') }),
    },
    ({ tripId, stepId, targetStepId }) =>
      inTurn(async () => {
        const { client, trip, steps } = await open(tripId);
        const moved = moveStay(steps, stepId, targetStepId);
        if (!moved.length) throw new Error('Give two different stays of this trip.');
        return reply({ moved: await moveAll(client, trip, moved) });
      }),
  );

  server.registerTool(
    'delete_step',
    {
      description: 'Deletes one step. Nothing else moves. Returns what was deleted.',
      inputSchema: z.object({ tripId, stepId }),
      annotations: { destructiveHint: true },
    },
    ({ tripId, stepId }) =>
      inTurn(async () => {
        const { client, trip, steps } = await open(tripId);
        const step = find(steps, stepId);
        await client.deleteStep(trip, step);
        const { etag, ...deleted } = step;
        return reply({ deleted });
      }),
  );

  return server;
}
