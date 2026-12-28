import { useState, type FormEvent } from 'react';
import { findPlaces, type Place } from '../geo';
import { nights, sortSteps, transportEnd } from '../itinerary';
import { addDays, type Step, type StepType } from '../steps';
import { ICONS } from './Timeline';

const zones = Intl.supportedValuesOf('timeZone');

interface Props {
  initial: Step;
  /** The steps of the trip, sorted. */
  steps: Step[];
  busy: boolean;
  readOnly: boolean;
  onSave: (step: Step, files: File[]) => void;
  onDelete: (step: Step) => void;
  onCancel: () => void;
}

export function StepForm({ initial, steps, busy, readOnly, onSave, onDelete, onCancel }: Props) {
  const [step, setStep] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState('');
  const [places, setPlaces] = useState<Place[]>([]);
  const set = (patch: Partial<Step>) => setStep((s) => ({ ...s, ...patch }));

  function setType(type: StepType) {
    const date = step.start.slice(0, 10);
    if (type === 'stay') {
      // Dates only. A step that was not a stay yet is proposed with one night.
      const last = step.end.slice(0, 10);
      const end = step.type !== 'stay' && last <= date ? addDays(date, 1) : last;
      set({ type, allDay: true, start: date, end });
    } else if (!step.id && step.type === 'stay') {
      set({ type, end: date });
    } else set({ type });
  }

  function toggleTime(timed: boolean) {
    const convert = (value: string, time: string) => (timed ? `${value}T${time}` : value.slice(0, 10));
    set({ allDay: !timed, start: convert(step.start, '10:00'), end: convert(step.end, '11:00') });
  }

  // Where the step being edited falls in the trip, with its current type and date.
  const trip = steps.some((s) => s.id === step.id) ? steps.map((s) => (s.id === step.id ? step : s)) : [...steps, step];
  const end = transportEnd(step, sortSteps(trip));
  const placed = step.type !== 'transport' || !!end;

  async function search() {
    setProblem('');
    try {
      const found = await findPlaces(step.location);
      setPlaces(found);
      if (!found.length) setProblem('No place found. Try a city or a fuller address.');
    } catch (e) {
      setProblem((e as Error).message);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    // Across two time zones the wall times can legitimately go "backwards".
    const sameZone = step.allDay || step.startZone === step.endZone;
    if (sameZone && step.end < step.start) return setProblem('The end is before the start.');
    onSave(step, files);
  }

  const zoneSelect = (key: 'startZone' | 'endZone', label: string) => (
    <label>
      {label}
      <select value={step[key]} onChange={(e) => set({ [key]: e.target.value })}>
        {!zones.includes(step[key]) && <option>{step[key]}</option>}
        {zones.map((z) => <option key={z}>{z}</option>)}
      </select>
    </label>
  );

  const dateType = step.allDay ? 'date' : 'datetime-local';

  return (
    <form onSubmit={submit}>
      <fieldset disabled={readOnly}>
      <div className="types" role="group" aria-label="Type">
        {(['stay', 'activity', 'transport'] as StepType[]).map((type) => (
          <button type="button" key={type} aria-pressed={step.type === type} onClick={() => setType(type)}>
            {ICONS[type]} {type[0].toUpperCase() + type.slice(1)}
          </button>
        ))}
      </div>
      <label>
        Title
        <input value={step.title} onChange={(e) => set({ title: e.target.value })} required />
      </label>
      {placed && (
        <>
          <label>
            {end === 'from' ? 'From' : end === 'to' ? 'To' : 'Location'}
            <span className="search">
              <input
                value={step.location}
                onChange={(e) => {
                  set({ location: e.target.value, lat: undefined, lon: undefined });
                  setPlaces([]);
                }}
              />
              <button type="button" onClick={search} disabled={!step.location.trim()}>Find</button>
            </span>
          </label>
          {places.length > 0 && (
            <ul className="places">
              {places.map((place) => (
                <li key={`${place.lat},${place.lon}`}>
                  <button type="button" onClick={() => { set({ lat: place.lat, lon: place.lon }); setPlaces([]); }}>
                    {place.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {step.lat !== undefined && <p className="located">✓ Placed on the map</p>}
        </>
      )}
      {step.type !== 'stay' && (
        <label className="check">
          <input type="checkbox" checked={!step.allDay} onChange={(e) => toggleTime(e.target.checked)} />
          Add a time
        </label>
      )}
      <label>
        {step.type === 'stay' ? 'Arrival' : 'Start'}
        <input
          type={dateType}
          value={step.start}
          onChange={(e) => {
            const start = e.target.value;
            // Moving the arrival of a stay keeps its number of nights.
            if (step.type === 'stay' && start) set({ start, end: addDays(start, nights(step)) });
            else set({ start });
          }}
          required
        />
      </label>
      {!step.allDay && zoneSelect('startZone', 'Start time zone')}
      {step.type === 'stay' ? (
        <label>
          Nights
          <input
            type="number"
            min={0}
            max={365}
            value={nights(step)}
            onChange={(e) => set({ end: addDays(step.start, Math.min(365, Math.max(0, Math.round(+e.target.value)))) })}
          />
        </label>
      ) : (
        <label>
          End
          <input type={dateType} value={step.end} onChange={(e) => set({ end: e.target.value })} required />
        </label>
      )}
      {!step.allDay && zoneSelect('endZone', 'End time zone')}
      <label>
        Notes
        <textarea rows={6} value={step.notes} onChange={(e) => set({ notes: e.target.value })} />
      </label>
      </fieldset>
      {!!step.attachments?.length && (
        <ul>
          {step.attachments.map((a) => (
            <li className="attachment" key={a.fileUrl}>
              <a href={a.fileUrl} target="_blank" rel="noreferrer">📎 {a.title ?? 'File'}</a>
              {!readOnly && (
                <button type="button" onClick={() => set({ attachments: step.attachments!.filter((x) => x !== a) })}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <label>
          Add files
          <input type="file" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />
        </label>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="row">
        {!readOnly && <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>}
        <button type="button" onClick={onCancel} disabled={busy}>{readOnly ? 'Back' : 'Cancel'}</button>
        {step.id && !readOnly && (
          <button type="button" className="danger" disabled={busy}
            onClick={() => confirm(`Delete "${step.title}"?`) && onDelete(step)}>
            Delete
          </button>
        )}
      </div>
    </form>
  );
}
