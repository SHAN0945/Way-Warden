import type { LocationObject } from 'expo-location';

import {
  BG_MIN_POST_INTERVAL_MS,
  handleBackgroundFixes,
  MAX_NOTIFICATIONS_PER_RUN,
  resetBackgroundState,
} from '@/lib/background-fixes';
import type { Incident } from '@/lib/incidents';
import { notifyIncident } from '@/lib/notify';
import { endServerSos, postLocation } from '@/lib/sos-api';
import { useIncidentsStore } from '@/stores/incidents-store';
import { useSosStore } from '@/stores/sos-store';

jest.mock('@/lib/storage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('@/lib/sos-api', () => ({ postLocation: jest.fn(), endServerSos: jest.fn() }));
jest.mock('@/lib/sos-device', () => ({ getBattery: jest.fn().mockResolvedValue(0.5) }));
jest.mock('@/lib/notify', () => ({ notifyIncident: jest.fn().mockResolvedValue(undefined) }));
const mockFetch = jest.fn();
jest.mock('@/lib/incidents-api', () => ({ fetchNearby: (...a: unknown[]) => mockFetch(...a) }));

const mockPost = jest.mocked(postLocation);
const mockEnd = jest.mocked(endServerSos);
const mockNotify = jest.mocked(notifyIncident);

const HERE = { latitude: 28.6129, longitude: 77.2295 };
const north = (m: number) => ({ latitude: HERE.latitude + m / 111_195, longitude: HERE.longitude });
const SESSION = { id: 's1', token: 't', liveUrl: 'https://x/live/s1' };

const fix = (p = HERE, timestamp = 0): LocationObject =>
  ({ coords: { ...p, accuracy: 5, heading: null, speed: null }, timestamp }) as never;

const inc = (id: string, p = north(-100)): Incident => ({
  id,
  category: 'theft',
  ...p,
  reportedAt: 0,
  lastReportedAt: 0,
  expiresAt: Number.MAX_SAFE_INTEGER,
  reports: 1,
});

let now = 10_000_000;
const run = (locations = [fix()], appActive = false) => handleBackgroundFixes(locations, { appActive, now });

beforeEach(() => {
  jest.clearAllMocks();
  resetBackgroundState();
  now += 10 * 60_000;
  mockPost.mockResolvedValue('ok');
  mockFetch.mockResolvedValue([]);
  useSosStore.setState({ server: null, pendingEnd: null, liveUpdatedAt: null });
  const s = useIncidentsStore.getState();
  s.setAlertsEnabled(false);
  useIncidentsStore.setState({ seen: {}, hidden: {} });
});

describe('live link in the background', () => {
  it('does nothing while the app is in the foreground (the foreground tracker owns it)', async () => {
    useSosStore.setState({ server: SESSION });
    await run([fix()], true);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('posts the newest fix, throttled to the foreground cadence', async () => {
    useSosStore.setState({ server: SESSION });
    await run([fix(north(10), 2), fix(north(50), 5), fix(north(20), 3)]);
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost.mock.calls[0][1].coords?.latitude).toBeCloseTo(north(50).latitude);
    expect(useSosStore.getState().liveUpdatedAt).toBe(now);

    now += BG_MIN_POST_INTERVAL_MS - 1;
    await run();
    expect(mockPost).toHaveBeenCalledTimes(1);
    now += 1;
    await run();
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it('drops the session when the server says it is gone', async () => {
    useSosStore.setState({ server: SESSION });
    mockPost.mockResolvedValue('gone');
    await run();
    expect(useSosStore.getState().server).toBeNull();
  });

  it('keeps trying to close a pending "I\'m safe" link', async () => {
    useSosStore.setState({ pendingEnd: SESSION });
    mockEnd.mockResolvedValueOnce(null);
    await run();
    expect(useSosStore.getState().pendingEnd).toEqual(SESSION);
    mockEnd.mockResolvedValueOnce({ message: 'm', smsDelivered: false });
    await run();
    expect(mockEnd).toHaveBeenLastCalledWith(SESSION, { notify: false });
    expect(useSosStore.getState().pendingEnd).toBeNull();
  });
});

describe('incident alerts in the background', () => {
  const enable = () => {
    useIncidentsStore.getState().setAlertsEnabled(true);
    useIncidentsStore.getState().setBackgroundAlerts(true);
  };

  it('needs background alerts switched on, not just alerts', async () => {
    mockFetch.mockResolvedValue([inc('a')]);
    useIncidentsStore.getState().setAlertsEnabled(true);
    await run();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('notifies about a close incident once, and leaves no banner behind', async () => {
    enable();
    mockFetch.mockResolvedValue([inc('a')]);
    await run();
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0].id).toBe('a');
    expect(useIncidentsStore.getState().banner).toBeNull();

    now += 120_000; // stale → refetch, same incident
    await run();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockNotify).toHaveBeenCalledTimes(1);
  });

  it(`caps notifications per run at ${MAX_NOTIFICATIONS_PER_RUN}; the rest come next run`, async () => {
    enable();
    const many = Array.from({ length: MAX_NOTIFICATIONS_PER_RUN + 2 }, (_, i) => inc(`i${i}`, north(-50 - i * 10)));
    mockFetch.mockResolvedValue(many);
    await run();
    expect(mockNotify).toHaveBeenCalledTimes(MAX_NOTIFICATIONS_PER_RUN);
    await run(); // within the fetch gap: no refetch, but the queued ones still go out
    expect(mockNotify).toHaveBeenCalledTimes(many.length);
    expect(new Set(mockNotify.mock.calls.map((c) => c[0].id)).size).toBe(many.length);
  });

  it("doesn't re-announce a banner that was already showing in the app", async () => {
    enable();
    useIncidentsStore.setState({ banner: inc('shown'), seen: { shown: 99_999_999 } });
    mockFetch.mockResolvedValue([inc('shown'), inc('new', north(-60))]);
    await run();
    expect(mockNotify.mock.calls.map((c) => c[0].id)).toEqual(['new']);
  });
});
