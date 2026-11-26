import type { SmsStatus } from '@/lib/sos';
import { MAX_HISTORY, useSosStore, type SosEventKind } from '@/stores/sos-store';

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

const store = () => useSosStore.getState();
const ev = (kind: SosEventKind, status: SmsStatus, at = 1000) => ({
  at,
  kind,
  status,
  recipients: 2,
  hadLocation: true,
});

beforeEach(() => {
  useSosStore.setState({ activeSince: null, history: [] });
});

describe('sos store', () => {
  it('activates on a delivered SOS (sent or unknown)', () => {
    store().record(ev('sos', 'sent', 1000));
    expect(store().activeSince).toBe(1000);

    useSosStore.setState({ activeSince: null });
    store().record(ev('sos', 'unknown', 2000));
    expect(store().activeSince).toBe(2000);
  });

  it('does not activate when the SOS was cancelled or failed', () => {
    store().record(ev('sos', 'cancelled'));
    store().record(ev('sos', 'failed'));
    expect(store().activeSince).toBeNull();
    expect(store().history).toHaveLength(2);
  });

  it('keeps the original start time on repeat SOS and updates', () => {
    store().record(ev('sos', 'sent', 1000));
    store().record(ev('update', 'sent', 2000));
    store().record(ev('sos', 'sent', 3000));
    expect(store().activeSince).toBe(1000);
  });

  it("ends the session only when the I'm-safe message went out", () => {
    store().record(ev('sos', 'sent', 1000));
    store().record(ev('safe', 'cancelled', 2000));
    expect(store().activeSince).toBe(1000);
    store().record(ev('safe', 'unknown', 3000));
    expect(store().activeSince).toBeNull();
  });

  it('does not activate on a 112 call', () => {
    store().record(ev('call', 'sent'));
    expect(store().activeSince).toBeNull();
  });

  it('keeps newest first and caps history', () => {
    for (let i = 0; i < MAX_HISTORY + 3; i++) store().record(ev('update', 'sent', i));
    expect(store().history).toHaveLength(MAX_HISTORY);
    expect(store().history[0].at).toBe(MAX_HISTORY + 2);
  });

  it('endSession clears active state but keeps history', () => {
    store().record(ev('sos', 'sent'));
    store().endSession();
    expect(store().activeSince).toBeNull();
    expect(store().history).toHaveLength(1);
  });
});
