import * as Location from 'expo-location';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackgroundAlertsCard } from '@/components/background-alerts-card';
import { PrimaryButton } from '@/components/primary-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing, WebTopInset } from '@/constants/theme';
import { useNow } from '@/hooks/use-now';
import { useTheme } from '@/hooks/use-theme';
import {
  annotate,
  CATEGORY_KEYS,
  formatDistance,
  INCIDENT_CATEGORIES,
  NEARBY_RADIUS_M,
  type IncidentCategory,
  type NearbyIncident,
} from '@/lib/incidents';
import { reportIncident } from '@/lib/incidents-api';
import { formatAgo } from '@/lib/sos';
import { captureSnapshot } from '@/lib/sos-device';
import { useIncidentsStore } from '@/stores/incidents-store';

type ReportState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'done'; text: string; ok: boolean };

export default function AlertsScreen() {
  const theme = useTheme();
  const now = useNow();
  const s = useIncidentsStore();
  const [permDenied, setPermDenied] = useState(false);
  const [category, setCategory] = useState<IncidentCategory | null>(null);
  const [report, setReport] = useState<ReportState>({ kind: 'idle' });
  const [goneNote, setGoneNote] = useState<{ text: string; ok: boolean } | null>(null);

  const nearby = s.here ? annotate(s.incidents, s.here, s.heading) : [];

  const turnOn = async () => {
    setPermDenied(false);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') return setPermDenied(true);
      s.setAlertsEnabled(true);
    } catch {
      setPermDenied(true);
    }
  };

  const retryLocation = async () => {
    try {
      await Location.requestForegroundPermissionsAsync();
    } catch {
      // The watcher re-checks and reports the result.
    }
    s.restartWatch();
  };

  const markGone = async (i: NearbyIncident) => {
    const r = await s.markGone(i);
    setGoneNote(
      r.ok
        ? {
            ok: true,
            text: r.cleared
              ? `Thanks — the ${INCIDENT_CATEGORIES[i.category].label.toLowerCase()} report was removed.`
              : "Thanks — hidden for you. It's removed for everyone once others nearby agree.",
          }
        : {
            ok: false,
            text:
              r.reason === 'rate-limited'
                ? "You've sent a lot of updates recently. Try again later."
                : "Couldn't reach the server. Check your connection and try again.",
          },
    );
  };

  const sendReport = async () => {
    if (!category) return;
    setReport({ kind: 'sending' });
    // Fresh fix: the watcher's last one may be stale or missing (alerts off).
    const snap = await captureSnapshot();
    if (!snap.coords) {
      return setReport({ kind: 'done', ok: false, text: "Couldn't get your location, so nothing was reported." });
    }
    const r = await reportIncident(category, snap.coords);
    if (!r.ok) {
      return setReport({
        kind: 'done',
        ok: false,
        text:
          r.reason === 'rate-limited'
            ? "You've sent a lot of reports recently. Try again later."
            : "Couldn't reach the server. Check your connection and try again.",
      });
    }
    s.addReported(r.incident);
    setCategory(null);
    setReport({
      kind: 'done',
      ok: true,
      text: r.merged
        ? 'Thanks — this matched a recent report nearby, which now shows it was seen again.'
        : 'Thanks — reported. People nearby with alerts on will be warned.',
    });
  };

  return (
    <ThemedView style={styles.fill}>
      <SafeAreaView style={styles.fill} edges={['top']}>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText type="subtitle">Nearby alerts</ThemedText>
          <ThemedText themeColor="textSecondary">
            Incidents other Way-Warden users reported near you. You&apos;re warned about anything
            within {formatDistance(300)}, or within {formatDistance(1000)} in the direction
            you&apos;re moving — while the app is open.
          </ThemedText>

          {!s.hydrated ? (
            <ActivityIndicator style={{ marginTop: Spacing.four }} />
          ) : !s.alertsEnabled ? (
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="smallBold">Alerts are off</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Turning them on uses your location while Way-Warden is open. Your location is only
                sent to look up reports nearby; it isn&apos;t stored.
              </ThemedText>
              <PrimaryButton label="Turn on nearby alerts" onPress={turnOn} />
              {permDenied && (
                <ThemedText type="small" style={{ color: theme.danger }}>
                  Location permission is needed for nearby alerts. You can allow it in your
                  device settings.
                </ThemedText>
              )}
            </ThemedView>
          ) : (
            <>
              <View style={styles.statusRow}>
                <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
                  {s.locationIssue ? 'Not watching — no location' : statusText(s.here != null, s.status, s.fetchedAt, now)}
                </ThemedText>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => s.setAlertsEnabled(false)}>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.link}>
                    Turn off
                  </ThemedText>
                </Pressable>
              </View>

              {s.locationIssue && (
                <ThemedView type="backgroundElement" style={styles.card}>
                  <ThemedText type="smallBold" style={{ color: theme.danger }}>
                    {s.locationIssue === 'denied' ? 'Location is blocked' : "Can't get your location"}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {s.locationIssue === 'denied'
                      ? 'Nearby alerts need location permission. Allow it, or turn it on in your device settings.'
                      : 'Check that location services are on, then try again.'}
                  </ThemedText>
                  <PrimaryButton label="Try again" onPress={retryLocation} />
                </ThemedView>
              )}

              {/* No background tasks on web. */}
              {Platform.OS !== 'web' && <BackgroundAlertsCard />}

              {s.here && s.status !== 'loading' && s.fetchedAt != null && nearby.length === 0 && (
                <ThemedView type="backgroundElement" style={styles.card}>
                  <ThemedText type="smallBold">Nothing reported nearby</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    No active reports within {formatDistance(NEARBY_RADIUS_M)}.
                  </ThemedText>
                </ThemedView>
              )}

              {goneNote && (
                <ThemedText
                  type="small"
                  accessibilityLiveRegion="polite"
                  style={goneNote.ok ? undefined : { color: theme.danger }}>
                  {goneNote.text}
                </ThemedText>
              )}

              {nearby.map((i) => (
                <IncidentRow key={i.id} incident={i} now={now} onGone={() => markGone(i)} />
              ))}
            </>
          )}

          <View style={styles.section}>
            <ThemedText type="smallBold">Report something here</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Reports are anonymous, placed to within about 100 m, and expire on their own.
              In an emergency, use SOS or call 112.
            </ThemedText>
            <View style={styles.chips}>
              {CATEGORY_KEYS.map((c) => {
                const on = category === c;
                return (
                  <Pressable
                    key={c}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      setCategory(on ? null : c);
                      setReport({ kind: 'idle' });
                    }}
                    style={[
                      styles.chip,
                      { borderColor: on ? theme.accent : theme.border },
                      on && { backgroundColor: theme.accent },
                    ]}>
                    <ThemedText type="small" style={on ? { color: theme.onAccent } : undefined}>
                      {INCIDENT_CATEGORIES[c].label}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
            <PrimaryButton
              label={report.kind === 'sending' ? 'Reporting…' : 'Report at my location'}
              disabled={!category || report.kind === 'sending'}
              onPress={sendReport}
            />
            {report.kind === 'done' && (
              <ThemedText
                type="small"
                accessibilityLiveRegion="polite"
                style={report.ok ? undefined : { color: theme.danger }}>
                {report.text}
              </ThemedText>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function statusText(hasFix: boolean, status: string, fetchedAt: number | null, now: number) {
  if (!hasFix) return 'Finding your location…';
  if (status === 'loading' && fetchedAt == null) return 'Checking for reports nearby…';
  if (status === 'error') return "Couldn't load reports. Retrying shortly.";
  if (fetchedAt == null) return 'Checking for reports nearby…';
  return `Watching your area · updated ${formatAgo(Math.max(0, now - fetchedAt))}`;
}

function IncidentRow({
  incident: i,
  now,
  onGone,
}: {
  incident: NearbyIncident;
  now: number;
  onGone: () => Promise<void>;
}) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const label = INCIDENT_CATEGORIES[i.category].label;
  return (
    <ThemedView
      type="backgroundElement"
      style={[styles.row, i.alert && { borderLeftColor: theme.danger, borderLeftWidth: 4 }]}>
      <View style={styles.rowTop}>
        <ThemedText type="smallBold" style={styles.flex}>
          {label}
        </ThemedText>
        {i.alert && (
          <ThemedText type="small" style={{ color: theme.danger }}>
            {i.ahead ? 'Ahead' : 'Close'}
          </ThemedText>
        )}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {formatDistance(i.distanceM)} {i.ahead ? 'ahead' : 'away'} · {formatAgo(Math.max(0, now - i.lastReportedAt))}
        {i.reports > 1 ? ` · ${i.reports} reports` : ''}
      </ThemedText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} is no longer there`}
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        hitSlop={8}
        onPress={async () => {
          setBusy(true);
          try {
            await onGone();
          } finally {
            setBusy(false); // harmless if the row already unmounted
          }
        }}
        style={styles.goneButton}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.link}>
          {busy ? 'Sending…' : 'No longer there'}
        </ThemedText>
      </Pressable>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  content: {
    padding: Spacing.three,
    paddingTop: Spacing.three + WebTopInset,
    paddingBottom: BottomTabInset + Spacing.six,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  link: { textDecorationLine: 'underline' },
  row: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.half },
  goneButton: { alignSelf: 'flex-start', paddingTop: Spacing.one },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  section: { gap: Spacing.two, marginTop: Spacing.three },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    minHeight: 36,
    justifyContent: 'center',
  },
});
