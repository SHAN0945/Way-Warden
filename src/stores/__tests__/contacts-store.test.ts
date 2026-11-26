import { MAX_CONTACTS, useContactsStore } from '@/stores/contacts-store';

jest.mock('@/lib/storage', () => {
  const mem = new Map<string, string>();
  return {
    appStorage: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    },
  };
});

const store = () => useContactsStore.getState();
const input = (n: number) => ({ name: `Person ${n}`, phone: `+9198765432${10 + n}`, relation: 'Friend' });

beforeEach(() => {
  useContactsStore.setState({ contacts: [] });
});

describe('contacts store', () => {
  it('makes the first contact primary', () => {
    store().add(input(1));
    store().add(input(2));
    expect(store().contacts.map((c) => c.isPrimary)).toEqual([true, false]);
  });

  it('rejects duplicate numbers', () => {
    store().add(input(1));
    expect(store().add({ ...input(1), name: 'Other' })).toEqual({
      ok: false,
      error: 'This number is already saved.',
    });
    expect(store().contacts).toHaveLength(1);
  });

  it(`caps at ${MAX_CONTACTS} contacts`, () => {
    for (let i = 0; i < MAX_CONTACTS; i++) expect(store().add(input(i)).ok).toBe(true);
    expect(store().add(input(MAX_CONTACTS)).ok).toBe(false);
    expect(store().contacts).toHaveLength(MAX_CONTACTS);
  });

  it('updates a contact but blocks taking another contact\'s number', () => {
    store().add(input(1));
    store().add(input(2));
    const [a, b] = store().contacts;

    expect(store().update(a.id, { ...input(1), name: 'Renamed' }).ok).toBe(true);
    expect(store().contacts[0].name).toBe('Renamed');

    expect(store().update(b.id, input(1)).ok).toBe(false);
    expect(store().contacts[1].phone).toBe(input(2).phone);
  });

  it('promotes a new primary when the primary is removed', () => {
    store().add(input(1));
    store().add(input(2));
    store().remove(store().contacts[0].id);
    expect(store().contacts).toHaveLength(1);
    expect(store().contacts[0].isPrimary).toBe(true);
  });

  it('keeps exactly one primary after setPrimary', () => {
    store().add(input(1));
    store().add(input(2));
    store().add(input(3));
    const target = store().contacts[2].id;
    store().setPrimary(target);
    expect(store().contacts.filter((c) => c.isPrimary).map((c) => c.id)).toEqual([target]);
  });

  it('persists contacts but not the hydrated flag', async () => {
    const { appStorage } = jest.requireMock('@/lib/storage');
    store().add(input(1));
    const saved = JSON.parse(await appStorage.getItem('ww-emergency-contacts'));
    expect(saved.state).toEqual({ contacts: store().contacts });
  });
});
