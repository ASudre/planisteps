import { describe, expect, it } from 'vitest';
import { changeNights, followArrival, insertDay, moveStay, nights, sortSteps, stayOf, gettingThereOrBack, transportPlace } from './itinerary';
import type { Step, StepType } from './steps';

const step = (id: string, type: StepType, start: string, end = start): Step => ({
  id, type, start, end, title: id, location: '', notes: '',
  allDay: !start.includes('T'), startZone: 'UTC', endZone: 'UTC',
});

const trip = [
  step('tokyo', 'stay', '2027-04-03', '2027-04-05'),
  step('museum', 'activity', '2027-04-04T10:00', '2027-04-04T12:00'),
  step('train', 'transport', '2027-04-05T09:00', '2027-04-05T11:00'),
  step('kyoto', 'stay', '2027-04-05', '2027-04-07'),
];
const dates = (steps: Step[]) => steps.map((s) => `${s.id} ${s.start} ${s.end}`);

describe('nights', () => {
  it('pushes what follows, but not what happens during the stay', () => {
    expect(dates(changeNights(trip, 'tokyo', 1))).toEqual([
      'tokyo 2027-04-03 2027-04-06',
      'train 2027-04-06T09:00 2027-04-06T11:00',
      'kyoto 2027-04-06 2027-04-08',
    ]);
  });

  it('pulls what follows when a night is removed', () => {
    expect(dates(changeNights(trip, 'tokyo', -1)).at(-1)).toBe('kyoto 2027-04-04 2027-04-06');
  });

  it('never goes below zero nights', () => {
    expect(changeNights([step('a', 'stay', '2027-04-03')], 'a', -1)).toEqual([]);
  });

  it('keeps arrival-day activities in place when a stop gets its first night', () => {
    const steps = [step('a', 'stay', '2027-04-03'), step('walk', 'activity', '2027-04-03')];
    expect(changeNights(steps, 'a', 1).map((s) => s.id)).toEqual(['a']);
  });

  it('starts the next step on the day you leave the last stay', () => {
    expect(insertDay(trip.at(-1))).toBe('2027-04-07');
    expect(nights(trip[0])).toBe(2);
    expect(insertDay()).toBeUndefined();
  });
});

describe('reordering stays', () => {
  const steps = [
    step('out', 'transport', '2027-04-03T08:00', '2027-04-03T10:00'),
    step('tokyo', 'stay', '2027-04-03', '2027-04-05'),
    step('museum', 'activity', '2027-04-04T10:00', '2027-04-04T12:00'),
    step('temple', 'activity', '2027-04-05'),
    step('kyoto', 'stay', '2027-04-05', '2027-04-08'),
    step('home', 'transport', '2027-04-08'),
  ];

  it('recalculates arrivals, moves activities and leaves transport alone', () => {
    expect(dates(moveStay(steps, 'kyoto', 'tokyo'))).toEqual([
      'tokyo 2027-04-06 2027-04-08',
      'museum 2027-04-07T10:00 2027-04-07T12:00',
      'temple 2027-04-03 2027-04-03',
      'kyoto 2027-04-03 2027-04-06',
    ]);
  });

  it('keeps a free day at the same place in the trip', () => {
    const gap = [step('a', 'stay', '2027-04-01', '2027-04-02'), step('b', 'stay', '2027-04-03', '2027-04-06')];
    expect(dates(moveStay(gap, 'a', 'b'))).toEqual(['a 2027-04-05 2027-04-06', 'b 2027-04-01 2027-04-04']);
  });

  it('does nothing when dropped on itself', () => {
    expect(moveStay(steps, 'tokyo', 'tokyo')).toEqual([]);
  });

  it('puts a stop without a night before the stay starting that day', () => {
    const same = [step('long', 'stay', '2027-04-01', '2027-04-03'), step('stop', 'stay', '2027-04-01')];
    expect(sortSteps(same).map((s) => s.id)).toEqual(['stop', 'long']);
  });
});

describe('inserting between steps', () => {
  const tokyo = step('tokyo', 'stay', '2027-04-03', '2027-04-05');
  const kyoto = step('kyoto', 'stay', '2027-04-05', '2027-04-07');

  it('proposes the day you arrive, or the day you leave at the end', () => {
    expect(insertDay(undefined, tokyo)).toBe('2027-04-03');
    expect(insertDay(tokyo, kyoto)).toBe('2027-04-05');
    expect(insertDay(kyoto)).toBe('2027-04-07');
  });

  it('proposes the day after a step that lasts one day', () => {
    const train = step('train', 'transport', '2027-04-05');
    expect(insertDay(train)).toBe('2027-04-06');
    // Never later than what it is inserted before.
    expect(insertDay(train, kyoto)).toBe('2027-04-05');
  });

  it('sorts transport before the stay it leads to, even with a time', () => {
    const out = step('out', 'transport', '2027-04-03T08:00', '2027-04-03T10:00');
    const train = step('train', 'transport', '2027-04-05');
    expect(sortSteps([tokyo, out, kyoto, train]).map((s) => s.id)).toEqual(['out', 'tokyo', 'train', 'kyoto']);
  });
});

describe('activities of a stay', () => {
  const tokyo = step('tokyo', 'stay', '2027-04-03', '2027-04-05');
  const kyoto = step('kyoto', 'stay', '2027-04-05', '2027-04-07');
  const owner = (type: StepType, date: string) => stayOf(step('x', type, date), [tokyo, kyoto])?.id;

  it('goes to the stay covering the day, the arriving one on a changeover', () => {
    expect(owner('activity', '2027-04-04T10:00')).toBe('tokyo');
    expect(owner('activity', '2027-04-05')).toBe('kyoto');
    expect(owner('activity', '2027-04-07')).toBe('kyoto');
    expect(owner('activity', '2027-04-09')).toBeUndefined();
    expect(owner('transport', '2027-04-04')).toBeUndefined();
  });
});

describe('transport places', () => {
  const out = step('out', 'transport', '2027-04-03');
  const back = step('back', 'transport', '2027-04-07');
  const all = sortSteps([out, ...trip, back]);

  it('asks where you come from and go to only at both ends of the trip', () => {
    expect(all.map((s) => transportPlace(s, all)).filter(Boolean)).toEqual(['from', 'to']);
    expect(transportPlace(out, all)).toBe('from');
    expect(transportPlace(back, all)).toBe('to');
    expect(transportPlace(trip[2], all)).toBeUndefined();
  });
});

describe('overnight transport', () => {
  const bus = step('train', 'transport', '2027-04-05T22:00', '2027-04-06T07:00');

  it('pushes what follows to the arrival day', () => {
    expect(dates(followArrival(trip, bus, trip[2]))).toEqual(['kyoto 2027-04-06 2027-04-08']);
  });

  it('brings it back when you arrive the same day again', () => {
    const late = [trip[0], trip[1], bus, step('kyoto', 'stay', '2027-04-06', '2027-04-08')];
    expect(dates(followArrival(late, trip[2], bus))).toEqual(['kyoto 2027-04-05 2027-04-07']);
  });

  it('leaves free days alone', () => {
    const later = [...trip.slice(0, 3), step('kyoto', 'stay', '2027-04-09', '2027-04-10')];
    expect(followArrival(later, bus, trip[2])).toEqual([]);
  });

  it('proposes the arrival day for the next step', () => {
    expect(insertDay(bus)).toBe('2027-04-06');
  });
});

describe('activity with nights', () => {
  const trek = step('trek', 'activity', '2027-04-04', '2027-04-06');

  it('has its own card, outside the stay it starts in', () => {
    expect(stayOf(trek, [trip[0], trek])).toBeUndefined();
  });

  it('still moves with that stay when stays are reordered', () => {
    const steps = [trip[0], trek, trip[3]];
    expect(dates(moveStay(steps, 'kyoto', 'tokyo'))).toContain('trek 2027-04-06 2027-04-08');
  });
});

describe('connecting transports', () => {
  const leg = (id: string, date: string) => step(id, 'transport', date);
  const connected = [
    leg('out1', '2027-04-01T08:00'), leg('out2', '2027-04-01T12:00'),
    trip[0],
    leg('hop1', '2027-04-05T08:00'), leg('hop2', '2027-04-05T12:00'),
    trip[3],
    leg('back1', '2027-04-07T08:00'), leg('back2', '2027-04-07T12:00'),
  ];

  it('asks for the transit city', () => {
    const asked = connected.filter((s) => s.type === 'transport').map((s) => `${s.id} ${transportPlace(s, connected)}`);
    expect(asked).toEqual(['out1 from', 'out2 from', 'hop1 to', 'hop2 undefined', 'back1 to', 'back2 to']);
  });

  it('counts both legs of the way there and back, not those in between', () => {
    const outer = connected.filter((s) => gettingThereOrBack(s, connected)).map((s) => s.id);
    expect(outer).toEqual(['out1', 'out2', 'back1', 'back2']);
  });
});
