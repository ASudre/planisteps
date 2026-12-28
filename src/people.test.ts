import { describe, expect, it, vi } from 'vitest';
import { peopleClient } from './people';

const trip = { id: 't', name: 'Japan', timeZone: 'UTC', isOwner: true, canEdit: true, folderId: 'f' };

function fakes() {
  const calendar = {
    listAccess: vi.fn().mockResolvedValue([{ id: 'user:Ann@x.com', email: 'Ann@x.com', role: 'writer' }]),
    invite: vi.fn(),
    removeAccess: vi.fn(),
  };
  const drive = {
    listShares: vi.fn().mockResolvedValue([
      { id: 'p1', email: 'ann@x.com', role: 'writer' },
      { id: 'p2', email: 'bob@x.com', role: 'reader' },
    ]),
    share: vi.fn(),
    unshare: vi.fn(),
  };
  return { calendar, drive, people: peopleClient(calendar as any, drive as any) };
}

describe('people of a trip', () => {
  it('merges calendar and folder access, whatever the case of the address', async () => {
    const [ann, bob] = await fakes().people.list(trip);
    expect(ann).toMatchObject({ calendar: { role: 'writer' }, folder: { id: 'p1' } });
    expect(bob.calendar).toBeUndefined();
  });

  it('removes both accesses', async () => {
    const { calendar, drive, people } = fakes();
    await people.remove(trip, (await people.list(trip))[0]);
    expect(drive.unshare).toHaveBeenCalledWith('f', 'p1');
    expect(calendar.removeAccess).toHaveBeenCalledWith(trip, 'user:Ann@x.com');
  });

  it('keeps the person listed if the files cannot be unshared', async () => {
    const { calendar, drive, people } = fakes();
    drive.unshare.mockRejectedValue(new Error('nope'));
    await expect(people.remove(trip, (await people.list(trip))[0])).rejects.toThrow('nope');
    expect(calendar.removeAccess).not.toHaveBeenCalled();
  });
});
