import AppTabs from '@/components/app-tabs';
import { BackgroundLocationManager } from '@/components/background-location-manager';
import { IncidentBanner } from '@/components/incident-banner';
import { IncidentWatcher } from '@/components/incident-watcher';
import { LiveLinkCloser } from '@/components/live-link-closer';
import { LiveTracker } from '@/components/live-tracker';
import { NotificationRouter } from '@/components/notification-router';

export default function TabsLayout() {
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
