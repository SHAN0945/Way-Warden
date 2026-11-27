import { Redirect } from 'expo-router';

import AppTabs from '@/components/app-tabs';
import { BackgroundLocationManager } from '@/components/background-location-manager';
import { IncidentBanner } from '@/components/incident-banner';
import { IncidentWatcher } from '@/components/incident-watcher';
import { LiveLinkCloser } from '@/components/live-link-closer';
import { LiveTracker } from '@/components/live-tracker';
import { NotificationRouter } from '@/components/notification-router';
import { useContactsStore } from '@/stores/contacts-store';
import { useOnboardingStore } from '@/stores/onboarding-store';

export default function TabsLayout() {
  // First run → welcome. People who already have contacts (e.g. from before the
  // welcome existed) skip it. Until both stores load, show the tabs: the SOS
  // button must never wait on onboarding.
  const needsWelcome = useOnboardingStore((s) => s.hydrated && !s.done);
  const noContacts = useContactsStore((s) => s.hydrated && s.contacts.length === 0);
  if (needsWelcome && noContacts) return <Redirect href="/welcome" />;

  return (
    <>
      <LiveTracker />
      <LiveLinkCloser />
      <IncidentWatcher />
      <BackgroundLocationManager />
      <NotificationRouter />
      <AppTabs />
      <IncidentBanner />
    </>
  );
}
