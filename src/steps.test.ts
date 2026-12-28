import { describe, expect, it } from 'vitest';
import { fromEvent, toEvent, type Step } from './steps';

const flight: Step = {
  type: 'transport',
  title: 'Paris → Tokyo',
  location: 'CDG',
  notes: 'Seat 32A',
  allDay: false,
  start: '2027-04-03T13:30',
  end: '2027-04-04T09:15',
  startZone: 'Europe/Paris',
  endZone: 'Asia/Tokyo',
};

describe('step <-> event', () => {
  it('keeps wall time and zone for each end of a flight', () => {
    const event = toEvent(flight);
    expect(event.start).toEqual({ date: null, dateTime: '2027-04-03T13:30:00', timeZone: 'Europe/Paris' });
    expect(event.end.timeZone).toBe('Asia/Tokyo');
  });

  it('reads Google offsets back as local time in the event zone', () => {
    const step = fromEvent(
      {
        ...toEvent(flight),
        // Google may answer in another offset than the event's own zone.
        start: { dateTime: '2027-04-03T11:30:00Z', timeZone: 'Europe/Paris' },
        end: { dateTime: '2027-04-04T02:15:00+02:00', timeZone: 'Asia/Tokyo' },
      },
      'UTC',
    );
    expect(step).toMatchObject(flight);
  });

  it('turns the inclusive last day into an exclusive end date and back', () => {
    const stay: Step = { ...flight, type: 'stay', allDay: true, start: '2027-04-29', end: '2027-04-30' };
    const event = toEvent(stay);
    expect(event.end.date).toBe('2027-05-01');
    expect(fromEvent(event, 'UTC').end).toBe('2027-04-30');
  });

  it('keeps the map position, and clears it when removed', () => {
    const placed = { ...flight, lat: 49.0097, lon: 2.5479 };
    expect(fromEvent(toEvent(placed), 'UTC')).toMatchObject({ lat: 49.0097, lon: 2.5479 });
    expect(toEvent(flight).extendedProperties?.shared).toMatchObject({ lat: null, lon: null });
  });

  it('ignores times on a stay', () => {
    const step = fromEvent(toEvent({ ...flight, type: 'stay' }), 'UTC');
    expect(step).toMatchObject({ allDay: true, start: '2027-04-03', end: '2027-04-04' });
  });

  it('accepts an event created directly in Google Calendar', () => {
    const step = fromEvent({ start: { date: '2027-04-05' }, end: { date: '2027-04-06' } }, 'UTC');
    expect(step).toMatchObject({ type: 'activity', title: '(untitled)', start: '2027-04-05', end: '2027-04-05' });
  });

  it('writes the type icon in the calendar title only', () => {
    const event = toEvent(flight);
    expect(event.summary).toBe('✈️ Paris → Tokyo');
    expect(fromEvent(event, 'UTC').title).toBe('Paris → Tokyo');
    // Without its variation selector, as some editors leave it.
    expect(fromEvent({ ...event, summary: '✈ Paris → Tokyo' }, 'UTC').title).toBe('Paris → Tokyo');
  });
});
