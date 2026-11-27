import { deleteLocalData, liveLinkBlocksDeletion } from '@/lib/local-data';
import { useContactsStore } from '@/stores/contacts-store';
import { useIncidentsStore } from '@/stores/incidents-store';
import { useOnboardingStore } from '@/stores/onboarding-store';
import { useSosStore } from '@/stores/sos-store';

const mockRemove = jest.fn();
jest.mock('@/lib/storage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: (k: string) => mockRemove(k) },
}));

const SESSION = { id: 's1', token: 't', liveUrl: 'https://x/live/s1' };

beforeEach(() => {
  mockRemove.mockReset();
  useSosStore.setState({ server: null, pendingEnd: null });
});

it('is blocked while a live link is open or still closing', () => {
  expect(liveLinkBlocksDeletion()).toBe(false);
  useSosStore.setState({ server: SESSION });
  expect(liveLinkBlocksDeletion()).toBe(true);
  useSosStore.setState({ server: null, pendingEnd: SESSION });
  expect(liveLinkBlocksDeletion()).toBe(true);
});

it('clears every store and removes every saved copy', async () => {
  useContactsStore.getState().add({ name: 'A', phone: '+919876543210', relation: 'Family' });
  useSosStore.setState({ history: [{ id: 'h', at: 1, kind: 'sos', status: 'sent', recipients: 1, hadLocation: true }] });
  useIncidentsStore.getState().setAlertsEnabled(true);
  useIncidentsStore.getState().setBackgroundAlerts(true);
  useIncidentsStore.setState({ seen: { a: 99_999_999 } });
  useOnboardingStore.getState().finish();

  await deleteLocalData();

  expect(useContactsStore.getState().contacts).toEqual([]);
  expect(useSosStore.getState().history).toEqual([]);
  expect(useIncidentsStore.getState()).toMatchObject({ alertsEnabled: false, backgroundAlerts: false, seen: {} });
  expect(useOnboardingStore.getState().done).toBe(false);
  expect(mockRemove.mock.calls.map((c) => c[0]).sort()).toEqual(
    ['ww-emergency-contacts', 'ww-incident-alerts', 'ww-onboarding', 'ww-sos-state'].sort(),
  );
});
