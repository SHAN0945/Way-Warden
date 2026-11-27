/**
 * Plain-language summary of what Way-Warden does with data. Every statement here
 * must match the code — update it whenever data handling changes:
 *   contacts → stores/contacts-store.ts (device), lib/sos-api.ts startServerSos
 *   sessions → server/session-store.ts (SESSION_TTL_MS + SESSION_RETAIN_AFTER_TTL_MS)
 *   nearby   → lib/incidents-api.ts fetchNearby (rounded, POST body, not stored)
 *   reports  → server/incident-service.ts (rounded, salted reporter key, expiry)
 *   limits   → server/redis-stores.ts RedisRateLimiter (hashed keys, ≤ 1 day)
 * This is not a legal privacy policy; publishing the app needs one of those too.
 */
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { INCIDENT_CATEGORIES } from '@/lib/incidents';
import { deleteLocalData, liveLinkBlocksDeletion } from '@/lib/local-data';
import { SESSION_RETAIN_AFTER_TTL_MS, SESSION_TTL_MS } from '@/server/session-store';

const HOURS = (ms: number) => Math.round(ms / 3_600_000);
const LONGEST_REPORT_DAYS = Math.round(
  Math.max(...Object.values(INCIDENT_CATEGORIES).map((c) => c.ttlHours)) / 24,
);

export default function PrivacyScreen() {
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <ThemedView style={styles.fill}>
      <SafeAreaView style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content}>
          <Pressable accessibilityRole="button" onPress={back} hitSlop={8} style={styles.back}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.underline}>
              ← Back
            </ThemedText>
          </Pressable>
          <ThemedText type="subtitle">Your data</ThemedText>
          <ThemedText themeColor="textSecondary">
            No account, no ads, no analytics. Here&apos;s everything Way-Warden keeps, and for how
            long.
          </ThemedText>

          <Section title="Emergency contacts">
            {Platform.OS === 'web'
              ? 'Saved in this browser (not encrypted — the phone app encrypts them).'
              : 'Saved on your phone, encrypted by the system keychain.'}{' '}
            Their names and
            numbers go to our server only when you press SOS, to create your live link — and are
            deleted with it.
          </Section>

          <Section title="When you press SOS">
            Your contacts are texted your location, battery level and a live link — currently from
            your own phone&apos;s messaging app. While the SOS is active the server keeps your
            recent locations so the link can show them to anyone who has it. After you tap
            &quot;I&apos;m safe&quot;, or after {HOURS(SESSION_TTL_MS)} hours, the link stops
            showing your location; the whole record is deleted{' '}
            {HOURS(SESSION_RETAIN_AFTER_TTL_MS)} hours after that.
          </Section>

          <Section title="Nearby alerts">
            Off unless you turn them on. Your location is rounded to about 100 m and sent only to
            look up reports near you — it isn&apos;t stored. With background alerts on, this keeps
            happening while the app is closed, and your phone shows that it&apos;s using location.
          </Section>

          <Section title="Reports you make">
            Just a category, a location rounded to about 100 m, and the time — no text, photos or
            name. Reports expire on their own (at most {LONGEST_REPORT_DAYS} days). To count how
            many different people reported something, the server keeps a scrambled code made from
            your internet address that can&apos;t be turned back into it.
          </Section>

          <Section title="Limiting abuse">
            To stop the service being misused, the server counts requests per internet address and
            per phone number texted. These counts are stored scrambled and disappear within a day.
          </Section>

          <Section title="Who runs the servers">
            The app&apos;s server runs on Expo (EAS Hosting) and stores data in Upstash Redis. We
            don&apos;t sell or share your data with anyone else.
          </Section>

          <Section title="Removing your data">
            Anything on the server deletes itself on the schedule above. To remove what&apos;s on
            this phone, use the button below — on iPhone, uninstalling alone may leave it in the
            keychain.
          </Section>

          <DeleteLocalData />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedText type="smallBold">{title}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {children}
      </ThemedText>
    </ThemedView>
  );
}

function DeleteLocalData() {
  const theme = useTheme();
  const [confirm, setConfirm] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const onPress = async () => {
    if (liveLinkBlocksDeletion()) return setBlocked(true);
    if (!confirm) return setConfirm(true);
    await deleteLocalData();
    router.replace('/welcome');
  };
  return (
    <View style={styles.deleteBox}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.deleteButton, { borderColor: theme.danger, opacity: pressed ? 0.7 : 1 }]}>
        <ThemedText type="smallBold" style={{ color: theme.danger }}>
          {confirm ? 'Tap again to delete everything' : 'Delete all my data on this phone'}
        </ThemedText>
      </Pressable>
      <ThemedText type="small" themeColor="textSecondary" accessibilityLiveRegion="polite">
        {blocked
          ? 'Your SOS live link is still open. Tap “I’m safe” on the SOS tab first, so the link stops showing your location.'
          : confirm
            ? 'Removes your contacts, SOS history and alert settings. This can’t be undone.'
            : ''}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    padding: Spacing.four,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  back: { alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  deleteBox: { gap: Spacing.two },
  deleteButton: {
    borderWidth: 2,
    borderRadius: Spacing.three,
    paddingVertical: Spacing.three,
    alignItems: 'center',
    minHeight: 48,
  },
});
