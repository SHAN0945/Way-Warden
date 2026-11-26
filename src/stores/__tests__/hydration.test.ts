/* eslint-disable @typescript-eslint/no-require-imports -- each test needs a fresh store module after jest.resetModules() */
/**
 * Stores must report `hydrated` with synchronous storage (web localStorage),
 * async storage (SecureStore), and corrupt saved data — otherwise the Contacts
 * tab spins forever and the SOS button stays disabled.
 */
type Mode = 'sync' | 'async' | 'corrupt';
let mockMode: Mode = 'sync';

jest.mock('@/lib/storage', () => ({
  appStorage: {
    getItem: (k: string) => {
      const saved =
        mockMode === 'corrupt'
          ? '{not json'
          : k === 'ww-emergency-contacts'
            ? JSON.stringify({
                state: {
                  contacts: [
                    { id: 'a', name: 'A', phone: '+919876543210', relation: 'Friend', isPrimary: true, createdAt: 1 },
                  ],
                },
                version: 0,
              })
            : JSON.stringify({ state: { activeSince: 42, history: [] }, version: 0 });
      return mockMode === 'async' ? Promise.resolve(saved) : saved;
    },
    setItem: () => {},
    removeItem: () => {},
  },
}));

const flush = () => new Promise((r) => setTimeout(r, 0));

describe.each<Mode>(['sync', 'async', 'corrupt'])('%s storage', (m) => {
  beforeEach(() => {
    mockMode = m;
    jest.resetModules();
  });

  it('contacts store hydrates', async () => {
    const { useContactsStore } = require('@/stores/contacts-store');
    await flush();
    expect(useContactsStore.getState().hydrated).toBe(true);
    expect(useContactsStore.getState().contacts).toHaveLength(m === 'corrupt' ? 0 : 1);
  });

  it('sos store hydrates', async () => {
    const { useSosStore } = require('@/stores/sos-store');
    await flush();
    expect(useSosStore.getState().hydrated).toBe(true);
    expect(useSosStore.getState().activeSince).toBe(m === 'corrupt' ? null : 42);
  });
});
