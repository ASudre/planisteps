import { expect, test } from 'vitest';
import type { Step } from '../src/steps';
import { buildStep } from './step';

const hotel: Step = {
  id: 'a', etag: '"1"', type: 'stay', title: 'Hotel', location: 'Kyoto', notes: 'n', allDay: true,
  start: '2027-04-01', end: '2027-04-04', startZone: 'Asia/Tokyo', endZone: 'Asia/Tokyo', lat: 35, lon: 135,
};

test('gives a new stay one night, in the time zone of the step before', () => {
  const step = buildStep({ type: 'stay', title: 'Inn', start: '2027-04-04' }, [hotel], 'Europe/Paris');
  expect(step).toMatchObject({ end: '2027-04-05', allDay: true, startZone: 'Asia/Tokyo' });
});

test('changes only what is given', () => {
  expect(buildStep({ title: 'Ryokan' }, [hotel], 'UTC', hotel)).toEqual({ ...hotel, title: 'Ryokan' });
});

test('keeps the nights of a moved step', () => {
  expect(buildStep({ start: '2027-04-10' }, [hotel], 'UTC', hotel).end).toBe('2027-04-13');
});

test('forgets the position of a location that changes', () => {
  expect(buildStep({ location: 'Nara' }, [hotel], 'UTC', hotel).lat).toBeUndefined();
});

test.each([
  [{ start: '2027-02-30' }, 'Invalid date'],
  [{ start: '2027-04-01T10:00', end: '2027-04-01T11:00' }, 'dates only'],
  [{ end: '2027-03-01' }, 'before the start'],
  [{ startZone: 'Mars' }, 'Unknown time zone'],
  [{ lat: 1 }, 'both lat and lon'],
])('refuses %o', (fields, message) => {
  expect(() => buildStep(fields, [hotel], 'UTC', hotel)).toThrow(message);
});
