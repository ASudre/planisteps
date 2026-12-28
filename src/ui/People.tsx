import { useEffect, useState, type FormEvent } from 'react';
import type { Person } from '../people';

interface Props {
  tripId: string;
  list: () => Promise<Person[]>;
  invite: (email: string, role: 'writer' | 'reader') => Promise<void>;
  remove: (person: Person) => Promise<void>;
}

const ROLES: Record<string, string> = { writer: 'Can edit', reader: 'Can view' };

export function People({ tripId, list, invite, remove }: Props) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'writer' | 'reader'>('writer');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const link = `${location.origin}${location.pathname}?join=${encodeURIComponent(tripId)}`;

  const failed = (e: unknown) => setStatus(`That did not work: ${e instanceof Error ? e.message : e}`);
  const reload = () => list().then(setPeople, failed);
  useEffect(() => {
    reload();
  }, [tripId]);

  /** Runs a change, then reloads, so the list shows what really happened. */
  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setStatus('');
    try {
      await action();
      setStatus(done);
    } catch (e) {
      failed(e);
    }
    await reload();
    setBusy(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setStatus('Link copied.');
    } catch {
      setStatus(`Copy this link: ${link}`);
    }
  }

  async function share() {
    try {
      await navigator.share({ title: 'Planisteps', url: link });
    } catch (e) {
      // Closing the share sheet is not an error.
      if ((e as Error).name !== 'AbortError') failed(e);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const address = email.trim();
    run(async () => {
      await invite(address, role);
      setEmail('');
    }, `${address} is invited. Now send them the join link.`);
  }

  return (
    <>
      {!people && !status && <p>Loading…</p>}
      {people?.length === 0 && <p>Nobody else has access yet.</p>}
      <ul>
        {people?.map((p) => (
          <li className="attachment" key={p.email}>
            <span className="person">
              {p.email}
              <small>
                {p.calendar ? (ROLES[p.calendar.role] ?? p.calendar.role) : 'Files only, no access to the steps'}
                {p.calendar && !p.folder && ' · no access to the files'}
              </small>
            </span>
            <button className="danger" disabled={busy}
              onClick={() => confirm(`Remove ${p.email} from this trip?`) && run(() => remove(p), `${p.email} was removed.`)}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form className="row" onSubmit={submit}>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="friend@gmail.com" aria-label="Email" required />
        <select value={role} onChange={(e) => setRole(e.target.value as 'writer' | 'reader')} aria-label="Access">
          <option value="writer">Can edit</option>
          <option value="reader">Can view</option>
        </select>
        <button className="primary" disabled={busy}>{busy ? 'Working…' : 'Invite'}</button>
      </form>
      <p>The trip only appears for someone once they open this link.</p>
      <div className="row">
        <button type="button" onClick={copy}>Copy link</button>
        {'share' in navigator && <button type="button" onClick={share}>Share link</button>}
      </div>
      {status && <p className="status" role="status">{status}</p>}
    </>
  );
}
