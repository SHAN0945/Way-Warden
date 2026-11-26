/**
 * SOS session + history. Persisted so an active SOS survives the app being killed:
 * on relaunch the screen still offers "Send update" / "I'm safe".
 * No coordinates are stored — only what happened and when.
 * `server` holds the live-link session (its update token is a secret — on
 * native this store is in SecureStore).
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { smsWentOut, type SmsStatus } from '@/lib/sos';
import type { ServerSession } from '@/lib/sos-api';
import { appStorage } from '@/lib/storage';

// SecureStore warns above ~2 KB per value; 10 events stay well under that.
export const MAX_HISTORY = 10;

export type SosEventKind = 'sos' | 'update' | 'safe' | 'call';

export type SosEvent = {
  id: string;
  at: number;
  kind: SosEventKind;
  /** SMS events: composer result. 'call': 'sent' if the dialer opened, else 'failed'. */
  status: SmsStatus;
  recipients: number;
  hadLocation: boolean;
  /** server = texted by the server; composer = phone SMS app; live = live-link update, no SMS. */
  via?: 'server' | 'composer' | 'live';
};

type SosState = {
  /** Set once an SOS SMS goes out; cleared by an "I'm safe" message or endSession(). */
  activeSince: number | null;
  history: SosEvent[];
  /** Live-link session on the server, while an SOS is active. */
  server: ServerSession | null;
  /** Last time the live link got a location fix (automatic tracking or manual). */
  liveUpdatedAt: number | null;
  /**
   * A live link the user ended ("I'm safe") while the server was unreachable.
   * Kept — with its token — until the server confirms it's closed, so the link
   * doesn't keep showing their location.
   */
  pendingEnd: ServerSession | null;
  hydrated: boolean;
  record: (event: Omit<SosEvent, 'id'>) => void;
  setServer: (session: ServerSession | null) => void;
  markLiveUpdate: (at: number) => void;
  setPendingEnd: (session: ServerSession | null) => void;
  endSession: () => void;
  clearHistory: () => void;
};

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const useSosStore = create<SosState>()(
  persist(
    (set, get) => ({
      activeSince: null,
      history: [],
      server: null,
      liveUpdatedAt: null,
      pendingEnd: null,
      hydrated: false,

      record: (event) => {
        const { activeSince, history } = get();
        let next = activeSince;
        if (smsWentOut(event.status)) {
          if (event.kind === 'sos' && next == null) next = event.at;
          if (event.kind === 'safe') next = null;
        }
        set({
          activeSince: next,
          ...(next == null ? { server: null, liveUpdatedAt: null } : {}),
          history: [{ ...event, id: newId() }, ...history].slice(0, MAX_HISTORY),
        });
      },

      setServer: (server) => set({ server }),
      markLiveUpdate: (at) => set({ liveUpdatedAt: at }),
      setPendingEnd: (pendingEnd) => set({ pendingEnd }),
      endSession: () => set({ activeSince: null, server: null, liveUpdatedAt: null }),
      clearHistory: () => set({ history: [] }),
    }),
    {
      name: 'ww-sos-state',
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({
        activeSince: s.activeSince,
        history: s.history,
        server: s.server,
        liveUpdatedAt: s.liveUpdatedAt,
        pendingEnd: s.pendingEnd,
      }),
      // Deferred: see contacts-store — sync storage runs this before useSosStore exists.
      onRehydrateStorage: () => () => {
        Promise.resolve().then(() => useSosStore.setState({ hydrated: true }));
      },
    },
  ),
);
