/**
 * /live/:id — opened by emergency contacts from the SOS text, usually in a phone
 * browser. Polls the public view; shows location only while the SOS is active.
 */
import { useLocalSearchParams } from 'expo-router';
import type { Metadata } from 'expo-router/server';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LiveMap } from '@/components/live-map';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { EMERGENCY_NUMBER, formatAgo, formatSosTime, mapsLink } from '@/lib/sos';
import type { PublicView } from '@/server/sos-service';

export const POLL_MS = 15_000;

/**
 * The URL is the only secret guarding someone's location: keep it out of search
 * engines, and don't leak it as a Referer when "Open in Maps" is tapped.
 */
export function generateMetadata(): Metadata {
  return {
    title: 'Way-Warden · Live location',
    robots: { index: false, follow: false, noarchive: true },
    referrer: 'no-referrer',
  };
}

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; view: PublicView; fetchedAt: number }
  | { kind: 'not-found' }
  | { kind: 'error'; last: { view: PublicView; fetchedAt: number } | null };

export default function LivePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const load = async () => {
      try {
        const res = await fetch(`/api/sos/${encodeURIComponent(id)}`, { cache: 'no-store' });
        if (cancelled) return;
        if (res.status === 404) return setState({ kind: 'not-found' });
        if (!res.ok) throw new Error(String(res.status));
        const view = (await res.json()) as PublicView;
        if (cancelled) return;
        setState({ kind: 'ok', view, fetchedAt: Date.now() });
        if (view.status !== 'active') return; // final state — stop polling
      } catch {
        if (cancelled) return;
        setState((prev) => ({
          kind: 'error',
          last: prev.kind === 'ok' ? prev : prev.kind === 'error' ? prev.last : null,
        }));
      }
      timer = setTimeout(load, POLL_MS);
    };
    load();

    const clock = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, [id]);

  const shown = state.kind === 'ok' ? state : state.kind === 'error' ? state.last : null;

  return (
    <ThemedView style={styles.fill}>
      <SafeAreaView style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            Way-Warden
          </ThemedText>

          {state.kind === 'loading' && <ActivityIndicator style={{ marginTop: Spacing.five }} />}

          {state.kind === 'not-found' && (
            <Notice title="Link not found">
              This SOS link is invalid. If someone sent you an emergency message, call them or{' '}
              {EMERGENCY_NUMBER}.
            </Notice>
          )}

          {state.kind === 'error' && (
            <ThemedText type="small" style={{ color: theme.danger }} accessibilityRole="alert">
              Can&apos;t reach the server — retrying. {shown ? 'Showing the last known update.' : ''}
            </ThemedText>
          )}

          {shown?.view.status === 'ended' && (
            <Notice title="They're safe">
              They marked themselves safe at {formatSosTime(new Date(shown.view.endedAt))}. Their
              location is no longer shared.
            </Notice>
          )}

          {shown?.view.status === 'expired' && (
            <Notice title="This SOS has expired">
              Location sharing stopped 24 hours after the alert. If you haven&apos;t heard from
              them, call them or {EMERGENCY_NUMBER}.
            </Notice>
          )}

          {shown?.view.status === 'active' && (
            <ActiveView view={shown.view} now={now} />
          )}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function ActiveView({ view, now }: { view: Extract<PublicView, { status: 'active' }>; now: number }) {
  const theme = useTheme();
  const { latest } = view;

  return (
    <>
      <View style={styles.headline}>
        <View style={[styles.dot, { backgroundColor: theme.danger }]} />
        <ThemedText type="subtitle" style={{ color: theme.danger }}>
          SOS — needs help
        </ThemedText>
      </View>
      <ThemedText themeColor="textSecondary">
        Alert sent {formatSosTime(new Date(view.startedAt))}. This page updates automatically.
      </ThemedText>

      {latest ? (
        <>
          <LiveMap latitude={latest.latitude} longitude={latest.longitude} />
          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">
              Last location {formatAgo(Math.max(0, now - latest.at))}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {latest.latitude.toFixed(5)}, {latest.longitude.toFixed(5)}
              {latest.accuracy != null ? ` · ±${Math.round(latest.accuracy)} m` : ''}
              {view.battery != null ? ` · battery ${Math.round(view.battery * 100)}%` : ''}
            </ThemedText>
          </ThemedView>
          <Button
            label="Open in Google Maps"
            color={theme.accent}
            onPress={() => Linking.openURL(mapsLink(latest.latitude, latest.longitude))}
          />
        </>
      ) : (
        <Notice title="No location yet">
          Their phone hasn&apos;t shared a location yet. This page will update when it does.
        </Notice>
      )}

      <Button
        label={`Call ${EMERGENCY_NUMBER}`}
        color={theme.danger}
        onPress={() => Linking.openURL(`tel:${EMERGENCY_NUMBER}`)}
      />
    </>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedText type="smallBold">{title}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {children}
      </ThemedText>
    </ThemedView>
  );
}

function Button({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, { borderColor: color, opacity: pressed ? 0.7 : 1 }]}>
      <ThemedText type="smallBold" style={{ color }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  headline: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  dot: { width: 14, height: 14, borderRadius: 7 },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  button: {
    borderWidth: 2,
    borderRadius: Spacing.three,
    paddingVertical: Spacing.three,
    alignItems: 'center',
    minHeight: 48,
  },
});
