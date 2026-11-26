import { act, render } from '@testing-library/react-native';

import { LiveLinkCloser, RETRY_END_MS } from '@/components/live-link-closer';
import { endServerSos } from '@/lib/sos-api';
import { useSosStore } from '@/stores/sos-store';

jest.mock('@/lib/storage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('@/lib/sos-api', () => ({ endServerSos: jest.fn() }));

const mockEnd = jest.mocked(endServerSos);
const SESSION = { id: 's1', token: 't', liveUrl: 'https://x/live/s1' };

beforeEach(() => {
  jest.useFakeTimers();
  mockEnd.mockReset();
  useSosStore.setState({ pendingEnd: null });
});
afterEach(() => jest.useRealTimers());

it('does nothing without a pending end', async () => {
  await render(<LiveLinkCloser />);
  await act(async () => {
    jest.advanceTimersByTime(RETRY_END_MS * 2);
  });
  expect(mockEnd).not.toHaveBeenCalled();
});

it('retries quietly until the server confirms, then stops', async () => {
  mockEnd.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue({ message: 'm', smsDelivered: false });
  useSosStore.setState({ pendingEnd: SESSION });
  await render(<LiveLinkCloser />);
  await act(async () => {});
  expect(mockEnd).toHaveBeenCalledTimes(1);
  expect(mockEnd).toHaveBeenLastCalledWith(SESSION, { notify: false });

  await act(async () => {
    jest.advanceTimersByTime(RETRY_END_MS);
  });
  expect(mockEnd).toHaveBeenCalledTimes(2);
  expect(useSosStore.getState().pendingEnd).toEqual(SESSION);

  await act(async () => {
    jest.advanceTimersByTime(RETRY_END_MS);
  });
  expect(mockEnd).toHaveBeenCalledTimes(3);
  expect(useSosStore.getState().pendingEnd).toBeNull();

  await act(async () => {
    jest.advanceTimersByTime(RETRY_END_MS * 3);
  });
  expect(mockEnd).toHaveBeenCalledTimes(3);
});

it("treats 'gone' (already ended or expired) as done", async () => {
  mockEnd.mockResolvedValue('gone');
  useSosStore.setState({ pendingEnd: SESSION });
  await render(<LiveLinkCloser />);
  await act(async () => {});
  expect(useSosStore.getState().pendingEnd).toBeNull();
});
