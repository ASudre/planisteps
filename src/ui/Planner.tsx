import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { calendarClient, type Trip } from '../google/calendar';
import { distanceKm, findPlaces } from '../geo';
import { driveClient } from '../google/drive';
import { ApiError } from '../google/request';
import { peopleClient } from '../people';
import { changeNights, followArrival, insertDay, hasPlace, moveStay, sortSteps, stayOf } from '../itinerary';
import { addDays, type Step } from '../steps';
import { daysBetween, shortDate } from './format';
import { MapView, type Preview } from './MapView';
import { People } from './People';
import { StepForm } from './StepForm';
import { Timeline } from './Timeline';
import { TripSettings } from './TripSettings';

const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const NO_STEPS: Step[] = [];

/** A stable colour per trip for its cover. */
// Kept between teal and magenta: other hues turn muddy when darkened.
const hue = (id: string) => 180 + [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 160, 0);

export function Planner({ token, onSignOut }: { token: string; onSignOut: () => void }) {
  const api = useMemo(() => calendarClient(token), [token]);
  const drive = useMemo(() => driveClient(token), [token]);
  const sharing = useMemo(() => peopleClient(api, drive), [api, drive]);
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [trip, setTrip] = useState<Trip | null>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [editing, setEditing] = useState<Step | null>(null);
  const [settings, setSettings] = useState(false);
  const [hovered, setHovered] = useState<string>();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const panel = useRef<HTMLElement>(null);
  const scrolled = useRef(0);

  // A form replaces the timeline: come back to where you were in it.
  useLayoutEffect(() => {
    if (!editing && !settings && panel.current) panel.current.scrollTop = scrolled.current;
  }, [editing, settings]);

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) return onSignOut();
      setError(e instanceof Error ? e.message : String(e));
    },
    [onSignOut],
  );

  useEffect(() => {
    async function load() {
      const url = new URL(location.href);
      const invited = url.searchParams.get('join');
      if (invited) {
        await api.join(invited).catch(fail);
        url.searchParams.delete('join');
        history.replaceState(null, '', url);
      }
      setTrips(await api.listTrips());
    }
    load().catch(fail);
  }, [api]);

  useEffect(() => {
    if (!trip) return;
    let stale = false;
    setSteps(null);
    api.listSteps(trip).then((s) => !stale && setSteps(s), fail);
    return () => {
      stale = true;
    };
  }, [api, trip?.id]);

  /** Runs a change, then reloads the steps, including after an edit conflict. */
  async function change(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
      setEditing(null);
      setSteps(await api.listSteps(trip!));
    } catch (e) {
      fail(e);
      if (e instanceof ApiError && e.status === 412) {
        setEditing(null);
        await api.listSteps(trip!).then(setSteps, fail);
      }
    } finally {
      setBusy(false);
    }
  }

  /** The trip with its Drive folder, created when the first file is added. */
  async function withFolder(current: Trip): Promise<Trip> {
    if (current.folderId) return current;
    if (!current.isOwner) {
      throw new Error('This trip has no files folder yet. Its owner creates it by adding a first file.');
    }
    const updated = await api.setFolder(current, await drive.createFolder(`Planisteps - ${current.name}`));
    setTrip(updated);
    setTrips((list) => list?.map((t) => (t.id === updated.id ? updated : t)) ?? null);
    return updated;
  }

  async function save(step: Step, files: File[]) {
    let attachments = step.attachments ?? [];
    if (files.length) {
      const { folderId } = await withFolder(trip!);
      for (const file of files) attachments = [...attachments, await drive.upload(folderId!, file)];
    }
    let position = { lat: step.lat, lon: step.lon };
    if (step.location && step.lat === undefined) {
      // A failed search must not block saving: the step just stays off the map.
      const [match] = await findPlaces(step.location).catch(() => []);
      if (match) position = { lat: match.lat, lon: match.lon };
    }
    await api.saveStep(trip!, { ...step, ...position, attachments });
    const previous = steps!.find((s) => s.id === step.id);
    for (const moved of followArrival(steps!, step, previous)) await api.moveStep(trip!, moved);
  }

  async function applyDates(moved: Step[]) {
    if (!moved.length) return;
    setBusy(true);
    setError('');
    // Show the result right away: saving several events takes a moment.
    setSteps((list) => sortSteps(list!.map((s) => moved.find((m) => m.id === s.id) ?? s)));
    try {
      // One at a time: each update is refused if someone else changed that step meanwhile.
      for (const step of moved) await api.moveStep(trip!, step);
    } catch (e) {
      fail(e);
      if (e instanceof ApiError && e.status === 412) {
        setError('The trip was changed elsewhere while dates were moving. Check the dates below.');
      }
    }
    // Reload even after a failure, to show what was actually moved.
    await api.listSteps(trip!).then(setSteps, fail);
    setBusy(false);
  }

  async function createTrip(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await api.createTrip(name.trim(), deviceZone);
      setTrips((t) => [...(t ?? []), created]);
      setTrip(created);
      setName('');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  function newStep(
    day = insertDay(steps?.filter((s) => !stayOf(s, steps)).at(-1)) ?? new Date().toLocaleDateString('sv-SE'),
    zone = steps?.at(-1)?.endZone ?? trip!.timeZone,
  ) {
    setEditing({
      type: 'stay',
      title: '',
      location: '',
      notes: '',
      allDay: true,
      start: day,
      end: addDays(day, 1),
      startZone: zone,
      endZone: zone,
    });
  }

  function newActivity(stay: Step, day: string) {
    setEditing({
      type: 'activity',
      title: '',
      location: '',
      notes: '',
      allDay: true,
      start: day,
      end: day,
      startZone: stay.startZone,
      endZone: stay.startZone,
    });
  }

  async function saveSettings(changes: { name: string; timeZone: string }) {
    setBusy(true);
    setError('');
    try {
      const updated = await api.updateTrip(trip!, changes);
      setTrip(updated);
      setTrips((list) => list?.map((t) => (t.id === updated.id ? updated : t)) ?? null);
      setSettings(false);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  /** Deletes or leaves the open trip, then goes back to the list. */
  async function removeTrip(action: (t: Trip) => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action(trip!);
      setTrips((list) => list?.filter((t) => t.id !== trip!.id) ?? null);
      closeTrip();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  function closeTrip() {
    setSettings(false);
    setTrip(null);
    scrolled.current = 0;
    setSteps(null);
    setEditing(null);
    setError('');
  }

  const alert = error && <p className="error" role="alert">{error}</p>;

  if (!trip) {
    return (
      <div className="home">
        <header className="hero">
          <div className="bar">
            <strong className="brand">Planisteps</strong>
            <button onClick={onSignOut}>Sign out</button>
          </div>
          <h1>Where to next?</h1>
          <form className="row" onSubmit={createTrip}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Japan 2027" aria-label="Trip name" required />
            <button className="primary" disabled={busy || !name.trim()}>Create trip</button>
          </form>
        </header>
        <main>
          {alert}
          <h2>Your trips</h2>
          {!trips && !error && <p>Loading…</p>}
          {trips?.length === 0 && <p>No trip yet. Create your first one above.</p>}
          <ul className="trips">
            {trips?.map((t) => (
              <li key={t.id}>
                <button
                  className="cover"
                  style={{ '--hue': hue(t.id) } as React.CSSProperties}
                  onClick={() => { setError(''); setTrip(t); }}
                >
                  <strong>{t.name}</strong>
                  {!t.isOwner && <small>Shared with you</small>}
                </button>
              </li>
            ))}
          </ul>
        </main>
      </div>
    );
  }

  const first = steps?.[0]?.start.slice(0, 10);
  const last = steps?.map((s) => s.end.slice(0, 10)).sort().at(-1);
  const km = Math.round(distanceKm((steps ?? []).flatMap((s) => (s.lat === undefined || stayOf(s, steps!) || !hasPlace(s, steps!) ? [] : [{ lat: s.lat, lon: s.lon! }]))));

  return (
    <div className="trip">
      <aside
        className="panel"
        ref={panel}
        onScroll={(e) => { if (!editing && !settings) scrolled.current = e.currentTarget.scrollTop; }}
      >
        <header className="hero" style={{ '--hue': hue(trip.id) } as React.CSSProperties}>
          <div className="bar">
            <button onClick={closeTrip}>← Trips</button>
            <button onClick={() => { setEditing(null); setError(''); setSettings(true); }}>⚙ Settings</button>
          </div>
          <h1>{trip.name}</h1>
          {first && last && <p>{shortDate(first)} – {shortDate(last)}</p>}
          <dl className="stats">
            <div><dd>{first && last ? daysBetween(first, last) + 1 : 0}</dd><dt>days</dt></div>
            <div><dd>{steps?.filter((s) => s.type === 'stay').length ?? 0}</dd><dt>stops</dt></div>
            <div><dd>{km.toLocaleString()}</dd><dt>km</dt></div>
          </dl>
        </header>
        <div className="content">
          {alert}
          {settings ? (
            <TripSettings
              trip={trip}
              busy={busy}
              people={
                <People
                  tripId={trip.id}
                  list={() => sharing.list(trip)}
                  invite={async (email, role) => sharing.invite(await withFolder(trip), email, role)}
                  remove={(person) => sharing.remove(trip, person)}
                />
              }
              onClose={() => setSettings(false)}
              onSave={saveSettings}
              onDelete={() => removeTrip(api.deleteTrip)}
              onLeave={() => removeTrip(api.leaveTrip)}
            />
          ) : editing ? (
            <StepForm
              key={editing.id ?? 'new'}
              initial={editing}
              steps={steps ?? NO_STEPS}
              onPreview={setPreview}
              busy={busy}
              readOnly={!trip.canEdit}
              onCancel={() => setEditing(null)}
              onSave={(step, files) => change(() => save(step, files))}
              onDelete={(step) => change(() => api.deleteStep(trip, step))}
            />
          ) : (
            <>
              {!steps && !error && <p>Loading…</p>}
              {steps?.length === 0 && <p>No step yet. Add your first one.</p>}
              <Timeline
                steps={steps ?? []}
                busy={busy}
                onSelect={setEditing}
                onAddActivity={newActivity}
                onInsert={(previous, next) =>
                  newStep(insertDay(previous, next), previous?.endZone ?? next?.startZone)
                }
                onHover={setHovered}
                readOnly={!trip.canEdit}
                onNights={(step, delta) => applyDates(changeNights(steps!, step.id!, delta))}
                onMove={(id, target) => applyDates(moveStay(steps!, id, target))}
              />
              {trip.canEdit && <button className="primary add" onClick={() => newStep()} disabled={!steps}>+ Add step</button>}
            </>
          )}
        </div>
      </aside>
      <MapView steps={steps ?? NO_STEPS} preview={preview} activeId={editing?.id ?? hovered} onSelect={(s) => { setSettings(false); setEditing(s); }} />
    </div>
  );
}
