/**
 * SOS flow: idle → countdown (cancellable) → sending → done.
 * Location/battery capture starts when the countdown starts, so the message is
 * usually ready the moment the countdown hits zero.
 *
 * Once an SOS has gone out the session stays active (see sos-store) and the user
 * can send location updates or an "I'm safe" message.
 */
import { useEffect, useRef, useState } from 'react';

import {
  buildSafeMessage,
  buildSosMessage,
  buildUpdateMessage,
  smsWentOut,
  SOS_COUNTDOWN_SECONDS,
  type SmsStatus,
  type SosSnapshot,
} from '@/lib/sos';
import { endServerSos, postLocation, startServerSos, type ServerSession } from '@/lib/sos-api';
import { callEmergencyNumber, captureSnapshot, sendSosSms } from '@/lib/sos-device';
import { useContactsStore } from '@/stores/contacts-store';
import { useSosStore } from '@/stores/sos-store';

export type SosAction = 'sos' | 'update' | 'safe';

export type SosOutcome =
  | {
      action: SosAction;
      channel: 'sms';
      status: SmsStatus;
      recipients: number;
      hadLocation: boolean;
      /** server = texted automatically; composer = user had to tap Send. */
      via: 'server' | 'composer';
      /** The message included a live-location link. */
      live: boolean;
    }
  /** Location pushed to the live link; contacts already have it, so no SMS. */
  | { action: 'update'; channel: 'live'; recipients: number; hadLocation: true }
  | { action: 'sos'; channel: 'call'; ok: boolean };

export type SosPhase =
  | { kind: 'idle' }
  | { kind: 'countdown'; remaining: number }
  | { kind: 'sending'; action: SosAction }
  | { kind: 'done'; outcome: SosOutcome };

const contactNumbers = () => useContactsStore.getState().contacts.map((c) => c.phone);

/**
 * Server first (texts contacts automatically + live link); phone SMS composer as
 * the fallback whenever the server is unreachable or couldn't deliver.
 */
async function run(action: SosAction, snapshot: Promise<SosSnapshot> | null): Promise<SosOutcome> {
  // Read contacts at send time, so edits made during the countdown count.
  const contacts = useContactsStore.getState().contacts.map(({ name, phone }) => ({ name, phone }));
  const numbers = contacts.map((c) => c.phone);
  const store = useSosStore.getState();
  const { record } = store;

  if (numbers.length === 0) {
    // Only reachable for 'sos' (the screen hides update/safe without contacts),
    // but calling 112 is the right fallback for any of them.
    const ok = await callEmergencyNumber();
    record({ at: Date.now(), kind: 'call', status: ok ? 'sent' : 'failed', recipients: 0, hadLocation: false });
    return { action: 'sos', channel: 'call', ok };
  }

  const recipients = numbers.length;
  const finish = async (
    message: string,
    hadLocation: boolean,
    serverDelivered: boolean,
    live: boolean,
  ): Promise<SosOutcome> => {
    const via = serverDelivered ? 'server' : 'composer';
    const status: SmsStatus = serverDelivered ? 'sent' : await sendSosSms(numbers, message);
    record({ at: Date.now(), kind: action, status, recipients, hadLocation, via });
    return { action, channel: 'sms', status, recipients, hadLocation, via, live };
  };

  if (action === 'sos') {
    const snap = await (snapshot ?? captureSnapshot());
    const server = await startServerSos(contacts, snap);
    const outcome = await finish(
      server?.message ?? buildSosMessage(snap),
      !!snap.coords,
      !!server?.smsDelivered,
      !!server,
    );
    // Only keep the live session if contacts actually got the link.
    if (server && outcome.channel === 'sms' && smsWentOut(outcome.status)) {
      useSosStore.getState().setServer(server.session);
      if (snap.coords) useSosStore.getState().markLiveUpdate(Date.now());
    }
    return outcome;
  }

  if (action === 'update') {
    const snap = await (snapshot ?? captureSnapshot());
    const session = store.server;
    if (session && snap.coords) {
      const r = await postLocation(session, snap);
      if (r === 'ok') {
        store.markLiveUpdate(Date.now());
        record({ at: Date.now(), kind: 'update', status: 'sent', recipients, hadLocation: true, via: 'live' });
        return { action: 'update', channel: 'live', recipients, hadLocation: true };
      }
      if (r === 'gone') store.setServer(null);
      // 'error' (offline?) falls through to SMS so contacts still get the fix.
    }
    const liveUrl = useSosStore.getState().server?.liveUrl;
    return finish(buildUpdateMessage(snap, { liveUrl }), !!snap.coords, false, !!liveUrl);
  }

  // action === 'safe'
  const session = store.server;
  if (!session) return finish(buildSafeMessage(new Date()), false, false, false);

  if (session.serverSms) {
    // The server texts contacts and closes the link in one step.
    const ended = await endServerSos(session);
    if (ended && ended !== 'gone') return finish(ended.message, false, ended.smsDelivered, false);
    const outcome = await finish(buildSafeMessage(new Date()), false, false, false);
    if (ended === null) keepTryingToEnd(session, outcome);
    return outcome;
  }

  // The phone texts contacts. Only close the link once that text actually went
  // out — if they cancel, the SOS (and the link contacts are watching) stays on.
  const outcome = await finish(buildSafeMessage(new Date()), false, false, false);
  if (outcome.channel === 'sms' && smsWentOut(outcome.status)) {
    const ended = await endServerSos(session, { notify: false });
    if (ended === null) keepTryingToEnd(session, outcome);
  }
  return outcome;
}

/** Server unreachable while ending: LiveLinkCloser retries until it's confirmed closed. */
function keepTryingToEnd(session: ServerSession, outcome: SosOutcome) {
  if (outcome.channel === 'sms' && smsWentOut(outcome.status)) {
    useSosStore.getState().setPendingEnd(session);
  }
}

export function useSos() {
  const [phase, setPhase] = useState<SosPhase>({ kind: 'idle' });
  const snapshot = useRef<Promise<SosSnapshot> | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Not tied to any effect's lifetime: a send must finish even if the phase
  // change re-runs effects. Only the final setState is guarded.
  const fire = (action: SosAction, snap: Promise<SosSnapshot> | null) => {
    setPhase({ kind: 'sending', action });
    run(action, snap).then((outcome) => {
      if (mounted.current) setPhase({ kind: 'done', outcome });
    });
  };

  const remaining = phase.kind === 'countdown' ? phase.remaining : null;

  useEffect(() => {
    if (remaining == null) return;
    const t = setTimeout(() => {
      if (remaining > 1) {
        setPhase({ kind: 'countdown', remaining: remaining - 1 });
        return;
      }
      const snap = snapshot.current;
      snapshot.current = null;
      fire('sos', snap);
    }, 1000);
    return () => clearTimeout(t);
  }, [remaining]);

  const busy = phase.kind === 'countdown' || phase.kind === 'sending';

  return {
    phase,
    start: () => {
      if (busy) return;
      // Warm up GPS during the countdown — but not when we'll just dial 112,
      // where a location permission prompt would only get in the way.
      snapshot.current = contactNumbers().length > 0 ? captureSnapshot() : null;
      setPhase({ kind: 'countdown', remaining: SOS_COUNTDOWN_SECONDS });
    },
    cancel: () => {
      if (phase.kind !== 'countdown') return;
      snapshot.current = null;
      setPhase({ kind: 'idle' });
    },
    sendUpdate: () => {
      if (!busy) fire('update', null);
    },
    markSafe: () => {
      if (busy) return;
      if (contactNumbers().length === 0) {
        // Nobody to tell (contacts deleted mid-session) — just close it.
        useSosStore.getState().endSession();
        return;
      }
      fire('safe', null);
    },
    reset: () => setPhase({ kind: 'idle' }),
  };
}
