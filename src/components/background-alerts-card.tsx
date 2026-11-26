/**
 * Opt-in for incident alerts while the app is closed. Native only.
 *
 * Order matters: notifications first (cheap, an in-app prompt), then "Always"
 * location — on Android 11+ that one leaves the app for Settings, so the card
 * explains it before the tap.
 */
import * as Location from 'expo-location';
import { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet } from 'react-native';

import { PrimaryButton } from '@/components/primary-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { requestNotificationPermission } from '@/lib/notify';
import { useIncidentsStore } from '@/stores/incidents-store';

const ALWAYS = Platform.OS === 'ios' ? '"Always"' : '"Allow all the time"';

type Problem = 'notifications' | 'location' | null;

export function BackgroundAlertsCard() {
  const theme = useTheme();
  const on = useIncidentsStore((s) => s.backgroundAlerts);
  const issue = useIncidentsStore((s) => s.backgroundIssue);
  const { setBackgroundAlerts, restartWatch } = useIncidentsStore.getState();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);

  const turnOn = async () => {
    setBusy(true);
    setProblem(null);
    try {
      if (!(await requestNotificationPermission())) return setProblem('notifications');
      const bg = await Location.requestBackgroundPermissionsAsync();
      if (bg.status !== 'granted') return setProblem('location');
      setBackgroundAlerts(true);
    } catch {
      setProblem('location');
    } finally {
      setBusy(false);
    }
  };

  const openSettings = () => {
    Linking.openSettings().catch(() => {});
  };

  if (!on) {
    return (
      <ThemedView type="backgroundElement" style={styles.card}>
        <ThemedText type="smallBold">Warn me when the app is closed</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Get a notification about incidents ahead of you even with your phone in your pocket.
          This needs notifications and location set to {ALWAYS}
          {Platform.OS === 'android' ? ' — Android will open Settings for that.' : '.'} An SOS live
          link also keeps updating in the background once that&apos;s allowed.
        </ThemedText>
        <PrimaryButton
          label={busy ? 'Setting up…' : 'Turn on background alerts'}
          disabled={busy}
          onPress={turnOn}
        />
        {problem && (
          <>
            <ThemedText type="small" style={{ color: theme.danger }} accessibilityLiveRegion="polite">
              {problem === 'notifications'
                ? 'Notifications are blocked for Way-Warden. Allow them in Settings, then try again.'
                : `Location needs to be set to ${ALWAYS} for alerts while the app is closed.`}
            </ThemedText>
            <SettingsLink onPress={openSettings} />
          </>
        )}
      </ThemedView>
    );
  }

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedText type="smallBold" style={issue ? { color: theme.danger } : undefined}>
        {issue ? 'Background alerts are paused' : 'Background alerts are on'}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {issue === 'permission'
          ? `Way-Warden no longer has notification permission or ${ALWAYS} location. Allow both in Settings.`
          : issue === 'unsupported'
            ? "This version of the app can't run in the background (Expo Go can't). Use the installed Way-Warden build."
            : "You'll get a notification about reports near you while Way-Warden is in the background. " +
              (Platform.OS === 'ios'
                ? 'iOS shows a location indicator while it works.'
                : 'Android shows an ongoing notification while it works.') +
              ' It stops if you swipe the app away.'}
      </ThemedText>
      {issue === 'permission' && (
        <>
          <SettingsLink onPress={openSettings} />
          <PrimaryButton label="Check again" onPress={restartWatch} />
        </>
      )}
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setBackgroundAlerts(false)}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.link}>
          Turn off background alerts
        </ThemedText>
      </Pressable>
    </ThemedView>
  );
}

function SettingsLink({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={onPress}>
      <ThemedText type="small" style={styles.link}>
        Open Settings
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  link: { textDecorationLine: 'underline', alignSelf: 'flex-start' },
});
