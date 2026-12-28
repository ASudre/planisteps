import { useState, type FormEvent, type ReactNode } from 'react';
import type { Trip } from '../google/calendar';

const zones = Intl.supportedValuesOf('timeZone');

interface Props {
  trip: Trip;
  busy: boolean;
  onSave: (changes: { name: string; timeZone: string }) => void;
  onDelete: () => void;
  onLeave: () => void;
  onClose: () => void;
  /** The list of people, for the owner. */
  people: ReactNode;
}

export function TripSettings({ trip, busy, onSave, onDelete, onLeave, onClose, people }: Props) {
  const [name, setName] = useState(trip.name);
  const [timeZone, setTimeZone] = useState(trip.timeZone);
  const [confirmation, setConfirmation] = useState('');
  function submit(event: FormEvent) {
    event.preventDefault();
    onSave({ name: name.trim(), timeZone });
  }

  return (
    <div className="settings">
      <button onClick={onClose}>← Back to the trip</button>
      <h2>Settings</h2>

      {trip.isOwner ? (
        <form onSubmit={submit}>
          <label>
            Trip name
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label>
            Default time zone
            <select value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
              {!zones.includes(timeZone) && <option>{timeZone}</option>}
              {zones.map((z) => <option key={z}>{z}</option>)}
            </select>
          </label>
          <button className="primary" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save'}</button>
        </form>
      ) : (
        <p>This trip is shared with you. You can {trip.canEdit ? 'view and edit' : 'only view'} it.</p>
      )}

      <h2>People</h2>
      {trip.isOwner ? people : <p>Only the owner can see and change who has access.</p>}

      <h2>{trip.isOwner ? 'Delete trip' : 'Leave trip'}</h2>
      {trip.isOwner ? (
        <>
          <p>This deletes the calendar and every step, for everyone, and cannot be undone. Files stay in Google Drive.</p>
          <label>
            Type “{trip.name}” to confirm
            <input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
          </label>
          <button className="danger" disabled={busy || confirmation !== trip.name} onClick={onDelete}>
            Delete trip
          </button>
        </>
      ) : (
        <>
          <p>The trip disappears from your list. Nothing is deleted.</p>
          <button className="danger" disabled={busy} onClick={() => confirm(`Leave "${trip.name}"?`) && onLeave()}>
            Leave trip
          </button>
        </>
      )}
    </div>
  );
}
