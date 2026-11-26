import { act, render } from '@testing-library/react-native';
import * as Location from 'expo-location';

import { LiveTracker, MIN_POST_INTERVAL_MS } from '@/components/live-tracker';
import { postLocation } from '@/lib/sos-api';
import { useSosStore } from '@/stores/sos-store';

jest.mock('@/lib/storage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('@/lib/sos-api', () => ({ postLocation: jest.fn() }));
jest.mock('@/lib/sos-device', () => ({ getBattery: jest.fn().mockResolvedValue(0.5) }));
jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  getForegroundPermissionsAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
}));

const SESSION = { id: 's1', token: 't', liveUrl: 'https://x/live/s1' };
const mockPost = jest.mocked(postLocation);
const mockPerm = jest.mocked(Location.getForegroundPermissionsAsync);
const mockWatch = jest.mocked(Location.watchPositionAsync);

let emit: (lat: number) => Promise<void>;
const remove = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.setSystemTime(1_000_000);
  mockPerm.mockResolvedValue({ status: 'granted' } as never);
  mockWatch.mockImplementation(async (_opts, cb) => {
    emit = async (lat) => {
      await act(async () => {
        await cb({ coords: { latitude: lat, longitude: 77, accuracy: 5 }, timestamp: 0 } as never);
      });
    };
    return { remove } as never;
  });
  mockPost.mockResolvedValue('ok');
  useSosStore.setState({ server: SESSION, liveUpdatedAt: null, activeSince: 1, hydrated: true });
});

afterEach(() => jest.useRealTimers());

const flush = () => act(async () => {});

describe('LiveTracker', () => {
  it('does nothing without a live session', async () => {
    useSosStore.setState({ server: null });
    await render(<LiveTracker />);
    await flush();
    expect(mockWatch).not.toHaveBeenCalled();
  });

  it('does not prompt or track without permission', async () => {
    mockPerm.mockResolvedValue({ status: 'denied' } as never);
    await render(<LiveTracker />);
    await flush();
    expect(mockWatch).not.toHaveBeenCalled();
  });

  const postedLats = () => mockPost.mock.calls.map((c) => c[1].coords?.latitude);
  const advance = (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });

  it('posts the first fix immediately', async () => {
    await render(<LiveTracker />);
    await flush();
    await emit(28.1);
    expect(mockPost).toHaveBeenCalledWith(SESSION, {
      coords: { latitude: 28.1, longitude: 77, accuracy: 5 },
      battery: 0.5,
    });
    expect(useSosStore.getState().liveUpdatedAt).toBe(1_000_000);
  });

  it('defers a throttled fix instead of dropping it (move once, then stand still)', async () => {
    await render(<LiveTracker />);
    await flush();
    await emit(28.1);
    await emit(28.2); // inside the window, and no further fixes ever arrive
    expect(postedLats()).toEqual([28.1]);

    await advance(MIN_POST_INTERVAL_MS);
    expect(postedLats()).toEqual([28.1, 28.2]);
  });

  it('sends only the newest of several throttled fixes', async () => {
    await render(<LiveTracker />);
    await flush();
    await emit(28.1);
    await emit(28.2);
    await emit(28.3);
    await emit(28.4);
    await advance(MIN_POST_INTERVAL_MS);
    expect(postedLats()).toEqual([28.1, 28.4]);
    await advance(MIN_POST_INTERVAL_MS * 3);
    expect(postedLats()).toEqual([28.1, 28.4]); // nothing pending → nothing sent
  });

  it('cancels a deferred post when the SOS ends', async () => {
    await render(<LiveTracker />);
    await flush();
    await emit(28.1);
    await emit(28.2);
    await act(async () => useSosStore.getState().endSession());
    await advance(MIN_POST_INTERVAL_MS * 2);
    expect(postedLats()).toEqual([28.1]);
  });

  it('stops when the server says the session is gone', async () => {
    mockPost.mockResolvedValue('gone');
    await render(<LiveTracker />);
    await flush();
    await emit(28.1);
    expect(useSosStore.getState().server).toBeNull();
    await flush();
    expect(remove).toHaveBeenCalled();
  });

  it('stops watching when the SOS ends', async () => {
    await render(<LiveTracker />);
    await flush();
    await act(async () => useSosStore.getState().endSession());
    expect(remove).toHaveBeenCalled();
  });
});
