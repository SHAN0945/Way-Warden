/**
 * "Delete all my data on this phone". Needed as a real button, not just
 * "uninstall the app": on iPhone the keychain (where SecureStore keeps our data)
 * can survive uninstalling.
 */
import { useContactsStore } from '@/stores/contacts-store';
import { useIncidentsStore } from '@/stores/incidents-store';
import { useOnboardingStore } from '@/stores/onboarding-store';
import { useSosStore } from '@/stores/sos-store';

/**
 * Not while a live link is open (or still being closed): its update token is
 * the only way to stop the link showing your location.
 */
export function liveLinkBlocksDeletion(): boolean {
  const s = useSosStore.getState();
  return s.server != null || s.pendingEnd != null;
}

/** Clears every store in memory, then removes its saved copy. */
export async function deleteLocalData(): Promise<void> {
  useContactsStore.setState({ contacts: [] });
  useSosStore.setState({ activeSince: null, history: [], server: null, liveUpdatedAt: null, pendingEnd: null });
  useIncidentsStore.getState().setAlertsEnabled(false); // also turns background alerts off
  useIncidentsStore.setState({ seen: {}, hidden: {} });
  useOnboardingStore.setState({ done: false });
  await Promise.all(
    [useContactsStore, useSosStore, useIncidentsStore, useOnboardingStore].map((s) =>
      Promise.resolve(s.persist.clearStorage()).catch(() => {}),
    ),
  );
}
