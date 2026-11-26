import { act, renderHook } from '@testing-library/react-native';

import { useSos } from '@/hooks/use-sos';
import { SOS_COUNTDOWN_SECONDS, type SosSnapshot } from '@/lib/sos';
import { endServerSos, postLocation, startServerSos } from '@/lib/sos-api';
import { callEmergencyNumber, captureSnapshot, sendSosSms } from '@/lib/sos-device';
import { useContactsStore } from '@/stores/contacts-store';
import { useSosStore } from '@/stores/sos-store';

jest.mock('@/lib/storage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('@/lib/sos-api', () => ({
  startServerSos: jest.fn(),
  postLocation: jest.fn(),
  endServerSos: jest.fn(),
}));
jest.mock('@/lib/sos-device', () => ({
  captureSnapshot: jest.fn(),
  sendSosSms: jest.fn(),
  callEmergencyNumber: jest.fn(),
}));

const mockCapture = jest.mocked(captureSnapshot);
const mockSms = jest.mocked(sendSosSms);
const mockCall = jest.mocked(callEmergencyNumber);
const mockStart = jest.mocked(startServerSos);
const mockPost = jest.mocked(postLocation);
const mockEnd = jest.mocked(endServerSos);

const SESSION = { id: 'sess1', token: 'tok', liveUrl: 'https://ww.example/live/sess1' };

const SNAP: SosSnapshot = {
  coords: { latitude: 28.6139, longitude: 77.209, accuracy: 10 },
  battery: 0.5,
  at: new Date(2026, 10, 23, 9, 5),
};

const contact = (n: number) => ({
  id: `c${n}`,
  name: `P${n}`,
  phone: `+91987654321${n}`,
  relation: 'Friend',
  isPrimary: n === 1,
  createdAt: n,
});

/** Run the whole countdown and let the async send settle. */
async function finishCountdown() {
  for (let i = 0; i < SOS_COUNTDOWN_SECONDS; i++) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
  await act(async () => {}); // flush the send's promise chain
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockCapture.mockResolvedValue(SNAP);
  mockSms.mockResolvedValue('sent');
  mockCall.mockResolvedValue(true);
  // Default: server unreachable, so the composer path runs (as before the API existed).
  mockStart.mockResolvedValue(null);
  mockPost.mockResolvedValue('error');
  mockEnd.mockResolvedValue(null);
  useContactsStore.setState({ contacts: [contact(1), contact(2)], hydrated: true });
  useSosStore.setState({ activeSince: null, history: [], server: null, liveUpdatedAt: null, pendingEnd: null, hydrated: true });
});

afterEach(() => jest.useRealTimers());

describe('useSos', () => {
  it('counts down then texts every contact with location', async () => {
    const { result } = await renderHook(() => useSos());

    await act(async () => result.current.start());
    expect(result.current.phase).toEqual({ kind: 'countdown', remaining: SOS_COUNTDOWN_SECONDS });
    expect(mockCapture).toHaveBeenCalledTimes(1); // started early

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.phase).toEqual({ kind: 'countdown', remaining: SOS_COUNTDOWN_SECONDS - 1 });
    expect(mockSms).not.toHaveBeenCalled();

    await finishCountdown();

    expect(mockSms).toHaveBeenCalledTimes(1);
    const [numbers, message] = mockSms.mock.calls[0];
    expect(numbers).toEqual(['+919876543211', '+919876543212']);
    expect(message).toContain('SOS from Way-Warden');
    expect(message).toContain('maps.google.com/?q=28.61390,77.20900');
    expect(mockCapture).toHaveBeenCalledTimes(1); // reused, not re-captured

    expect(result.current.phase).toEqual({
      kind: 'done',
      outcome: {
        action: 'sos',
        channel: 'sms',
        status: 'sent',
        recipients: 2,
        hadLocation: true,
        via: 'composer',
        live: false,
      },
    });
    expect(useSosStore.getState().activeSince).not.toBeNull();
    expect(useSosStore.getState().history[0]).toMatchObject({ kind: 'sos', status: 'sent' });
  });

  it('cancel during countdown sends nothing', async () => {
    const { result } = await renderHook(() => useSos());
    await act(async () => result.current.start());
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    await act(async () => result.current.cancel());
    expect(result.current.phase).toEqual({ kind: 'idle' });

    await finishCountdown();
    expect(mockSms).not.toHaveBeenCalled();
    expect(mockCall).not.toHaveBeenCalled();
    expect(useSosStore.getState().history).toHaveLength(0);
  });

  it('pressing start twice does not restart the countdown', async () => {
    const { result } = await renderHook(() => useSos());
    await act(async () => result.current.start());
    // One tick per act: the next timeout is only scheduled after React commits.
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    }
    await act(async () => result.current.start());
    expect(result.current.phase).toEqual({ kind: 'countdown', remaining: SOS_COUNTDOWN_SECONDS - 2 });
  });

  it('calls 112 when there are no contacts, without asking for location', async () => {
    useContactsStore.setState({ contacts: [] });
    const { result } = await renderHook(() => useSos());
    await act(async () => result.current.start());
    await finishCountdown();

    expect(mockCall).toHaveBeenCalledTimes(1);
    expect(mockSms).not.toHaveBeenCalled();
    expect(mockCapture).not.toHaveBeenCalled();
    expect(result.current.phase).toEqual({
      kind: 'done',
      outcome: { action: 'sos', channel: 'call', ok: true },
    });
    expect(useSosStore.getState().activeSince).toBeNull();
    expect(useSosStore.getState().history[0]).toMatchObject({ kind: 'call', status: 'sent' });
  });

  it('includes a contact added during the countdown', async () => {
    const { result } = await renderHook(() => useSos());
    await act(async () => result.current.start());
    useContactsStore.setState({ contacts: [contact(1), contact(2), contact(3)] });
    await finishCountdown();
    expect(mockSms.mock.calls[0][0]).toHaveLength(3);
  });

  it('does not activate when the user backs out of the SMS app', async () => {
    mockSms.mockResolvedValue('cancelled');
    const { result } = await renderHook(() => useSos());
    await act(async () => result.current.start());
    await finishCountdown();
    expect(useSosStore.getState().activeSince).toBeNull();
    expect(result.current.phase).toMatchObject({ kind: 'done', outcome: { status: 'cancelled' } });
  });

  it('sends without location when none is available', async () => {
    mockCapture.mockResolvedValue({ ...SNAP, coords: null });
    const { result } = await renderHook(() => useSos());
    await act(async () => result.current.start());
    await finishCountdown();
    expect(mockSms.mock.calls[0][1]).toContain('Location: unavailable');
    expect(result.current.phase).toMatchObject({ outcome: { hadLocation: false } });
  });

  it('location update sends fresh coordinates immediately', async () => {
    useSosStore.setState({ activeSince: 1000 });
    const { result } = await renderHook(() => useSos());
    await act(async () => result.current.sendUpdate());

    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(mockSms.mock.calls[0][1]).toContain('Way-Warden update');
    expect(result.current.phase).toMatchObject({ kind: 'done', outcome: { action: 'update' } });
    expect(useSosStore.getState().activeSince).toBe(1000);
  });

  it("I'm safe ends the session and skips location", async () => {
    useSosStore.setState({ activeSince: 1000 });
    const { result } = await renderHook(() => useSos());
    await act(async () => result.current.markSafe());

    expect(mockCapture).not.toHaveBeenCalled();
    expect(mockSms.mock.calls[0][1]).toContain("I'm safe");
    expect(useSosStore.getState().activeSince).toBeNull();
  });

  it("I'm safe with no contacts just ends the session", async () => {
    useContactsStore.setState({ contacts: [] });
    useSosStore.setState({ activeSince: 1000 });
    const { result } = await renderHook(() => useSos());
    await act(async () => result.current.markSafe());
    expect(mockSms).not.toHaveBeenCalled();
    expect(useSosStore.getState().activeSince).toBeNull();
  });

  it('finishes the send even if the screen unmounts mid-send', async () => {
    let release!: (s: 'sent') => void;
    mockSms.mockReturnValue(new Promise((r) => (release = r)));
    const { result, unmount } = await renderHook(() => useSos());
    await act(async () => result.current.start());
    await finishCountdown();
    expect(result.current.phase).toEqual({ kind: 'sending', action: 'sos' });

    await unmount();
    await act(async () => release('sent'));
    expect(useSosStore.getState().history[0]).toMatchObject({ kind: 'sos', status: 'sent' });
  });

  describe('with the server', () => {
    const start = async () => {
      const hook = await renderHook(() => useSos());
      await act(async () => hook.result.current.start());
      await finishCountdown();
      return hook;
    };

    it('server reachable but not delivering: composer gets the message with the live link', async () => {
      mockStart.mockResolvedValue({ session: SESSION, message: 'SERVER MSG with live link', smsDelivered: false });
      const { result } = await start();

      expect(mockStart.mock.calls[0][0]).toEqual([
        { name: 'P1', phone: '+919876543211' },
        { name: 'P2', phone: '+919876543212' },
      ]);
      expect(mockSms).toHaveBeenCalledWith(['+919876543211', '+919876543212'], 'SERVER MSG with live link');
      expect(result.current.phase).toMatchObject({ outcome: { via: 'composer', live: true } });
      expect(useSosStore.getState().server).toEqual(SESSION);
      expect(useSosStore.getState().liveUpdatedAt).not.toBeNull();
    });

    it('server delivered: no composer at all', async () => {
      mockStart.mockResolvedValue({ session: SESSION, message: 'x', smsDelivered: true });
      const { result } = await start();
      expect(mockSms).not.toHaveBeenCalled();
      expect(result.current.phase).toMatchObject({ outcome: { status: 'sent', via: 'server', live: true } });
      expect(useSosStore.getState().history[0]).toMatchObject({ kind: 'sos', via: 'server' });
    });

    it('drops the live session if the user backs out of the composer', async () => {
      mockStart.mockResolvedValue({ session: SESSION, message: 'x', smsDelivered: false });
      mockSms.mockResolvedValue('cancelled');
      await start();
      expect(useSosStore.getState().server).toBeNull();
      expect(useSosStore.getState().activeSince).toBeNull();
    });

    it('update with a live session posts location, no SMS', async () => {
      useSosStore.setState({ activeSince: 1000, server: SESSION });
      mockPost.mockResolvedValue('ok');
      const { result } = await renderHook(() => useSos());
      await act(async () => result.current.sendUpdate());

      expect(mockPost).toHaveBeenCalledWith(SESSION, SNAP);
      expect(mockSms).not.toHaveBeenCalled();
      expect(result.current.phase).toMatchObject({ outcome: { action: 'update', channel: 'live' } });
      expect(useSosStore.getState().history[0]).toMatchObject({ kind: 'update', via: 'live' });
    });

    it('update while offline falls back to SMS, still including the live link', async () => {
      useSosStore.setState({ activeSince: 1000, server: SESSION });
      mockPost.mockResolvedValue('error');
      const { result } = await renderHook(() => useSos());
      await act(async () => result.current.sendUpdate());

      expect(mockSms.mock.calls[0][1]).toContain(SESSION.liveUrl);
      expect(useSosStore.getState().server).toEqual(SESSION); // kept for later retries
    });

    it('update on an ended server session drops it and texts instead', async () => {
      useSosStore.setState({ activeSince: 1000, server: SESSION });
      mockPost.mockResolvedValue('gone');
      const { result } = await renderHook(() => useSos());
      await act(async () => result.current.sendUpdate());

      expect(useSosStore.getState().server).toBeNull();
      expect(mockSms.mock.calls[0][1]).not.toContain('live');
    });

    describe("I'm safe", () => {
      const safe = async (session: typeof SESSION & { serverSms?: boolean }) => {
        useSosStore.setState({ activeSince: 1000, server: session });
        const { result } = await renderHook(() => useSos());
        await act(async () => result.current.markSafe());
        return result;
      };

      it('server texts contacts: one call ends it, no composer', async () => {
        mockEnd.mockResolvedValue({ message: 'safe', smsDelivered: true });
        await safe({ ...SESSION, serverSms: true });
        expect(mockEnd).toHaveBeenCalledWith({ ...SESSION, serverSms: true });
        expect(mockSms).not.toHaveBeenCalled();
        expect(useSosStore.getState()).toMatchObject({ activeSince: null, server: null, pendingEnd: null });
      });

      it('server texts contacts but is unreachable: composer instead, link closed later', async () => {
        await safe({ ...SESSION, serverSms: true });
        expect(mockSms.mock.calls[0][1]).toContain("I'm safe");
        expect(useSosStore.getState()).toMatchObject({ activeSince: null, server: null });
        expect(useSosStore.getState().pendingEnd).toMatchObject({ id: SESSION.id });
      });

      it('phone texts contacts: composer first, then closes the link without re-notifying', async () => {
        const order: string[] = [];
        mockSms.mockImplementation(async () => (order.push('sms'), 'sent'));
        mockEnd.mockImplementation(async () => (order.push('end'), { message: 'm', smsDelivered: false }));
        await safe(SESSION);
        expect(order).toEqual(['sms', 'end']);
        expect(mockEnd).toHaveBeenCalledWith(SESSION, { notify: false });
        expect(useSosStore.getState()).toMatchObject({ activeSince: null, server: null, pendingEnd: null });
      });

      it('cancelling the composer leaves the SOS and the live link running', async () => {
        mockSms.mockResolvedValue('cancelled');
        const result = await safe(SESSION);
        expect(mockEnd).not.toHaveBeenCalled();
        expect(useSosStore.getState()).toMatchObject({ activeSince: 1000, server: SESSION, pendingEnd: null });
        expect(result.current.phase).toMatchObject({ outcome: { action: 'safe', status: 'cancelled' } });
      });

      it('texted, but the server is unreachable: remembered for retry', async () => {
        await safe(SESSION);
        expect(useSosStore.getState()).toMatchObject({ activeSince: null, server: null });
        expect(useSosStore.getState().pendingEnd).toEqual(SESSION);
      });

      it('already ended on the server: nothing to retry', async () => {
        mockEnd.mockResolvedValue('gone');
        await safe(SESSION);
        expect(useSosStore.getState().pendingEnd).toBeNull();
      });
    });
  });
});
