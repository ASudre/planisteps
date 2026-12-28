import type { Step } from '../steps';

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', options);

export const dayLabel = (date: string) => format(date, { weekday: 'short', day: 'numeric', month: 'short' });
export const shortDate = (date: string) => format(date, { day: 'numeric', month: 'short', year: 'numeric' });

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function when(step: Step): string {
  const [startDay, startTime] = step.start.split('T');
  const [endDay, endTime] = step.end.split('T');
  if (step.allDay) return startDay === endDay ? '' : `Until ${dayLabel(endDay)}`;
  return `${startTime} → ${startDay === endDay ? '' : `${dayLabel(endDay)} `}${endTime}`;
}
