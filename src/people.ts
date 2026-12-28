import type { calendarClient, Trip } from './google/calendar';
import type { driveClient } from './google/drive';

export interface Person {
  email: string;
  /** Access to the steps. */
  calendar?: { id: string; role: string };
  /** Access to the files. */
  folder?: { id: string; role: string };
}

/** Sharing a trip means sharing two things, its calendar and its files folder: this keeps them together. */
export function peopleClient(calendar: ReturnType<typeof calendarClient>, drive: ReturnType<typeof driveClient>) {
  async function list(trip: Trip): Promise<Person[]> {
    const [rules, shares] = await Promise.all([
      calendar.listAccess(trip),
      trip.folderId ? drive.listShares(trip.folderId) : [],
    ]);
    const people = new Map<string, Person>();
    const person = (email: string) => {
      const key = email.toLowerCase();
      if (!people.has(key)) people.set(key, { email });
      return people.get(key)!;
    };
    for (const { id, email, role } of rules) person(email).calendar = { id, role };
    for (const { id, email, role } of shares) person(email).folder = { id, role };
    return [...people.values()].sort((a, b) => a.email.localeCompare(b.email));
  }

  return {
    list,

    /** `trip` must have its folder. */
    async invite(trip: Trip, email: string, role: 'writer' | 'reader'): Promise<void> {
      await drive.share(trip.folderId!, email, role);
      await calendar.invite(trip, email, role);
    },

    /** Files first: if that fails, the person stays listed and you can try again. */
    async remove(trip: Trip, person: Person): Promise<void> {
      if (person.folder) await drive.unshare(trip.folderId!, person.folder.id);
      if (person.calendar) await calendar.removeAccess(trip, person.calendar.id);
    },
  };
}
