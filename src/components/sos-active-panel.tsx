import { useEffect, useState } from 'react';
import { Pressable, Share, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatAgo, formatSosTime } from '@/lib/sos';

type Props = {
  activeSince: number;
  /** Set when the server created a live link for this SOS. */
  liveUrl?: string | null;
  liveUpdatedAt?: number | null;
  contactCount: number;
  onUpdate: () => void;
  onSafe: () => void;
};

/** Shown while an SOS is active: send fresh location, or stand contacts down. */
export function SosActivePanel({
  activeSince,
  liveUrl,
  liveUpdatedAt,
  contactCount,
  onUpdate,
  onSafe,
}: Props) {
  const theme = useTheme();
  // Two-tap confirm: an accidental "I'm safe" would tell contacts to stop looking.
  const [confirmSafe, setConfirmSafe] = useState(false);
  // Re-render every 30 s so "updated 2 min ago" stays honest.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  return (
    <ThemedView style={[styles.card, { borderColor: theme.danger }]}>
      <View style={styles.header}>
        <View style={[styles.dot, { backgroundColor: theme.danger }]} />
        <ThemedText type="smallBold" style={{ color: theme.danger }}>
          SOS active since {formatSosTime(new Date(activeSince))}
        </ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {contactCount > 0
          ? `Send your latest location to ${contactCount} contact${contactCount > 1 ? 's' : ''}, or let them know you're safe.`
          : 'You have no contacts left to update. Ending the SOS only clears it on this phone.'}
      </ThemedText>

      {liveUrl && (
        <ThemedView type="backgroundElement" style={styles.live}>
          <View style={styles.liveText}>
            <ThemedText type="smallBold">Live location on</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {liveUpdatedAt
                ? `Updated ${formatAgo(Math.max(0, now - liveUpdatedAt))} · while the app is open`
                : 'Waiting for a location fix'}
            </ThemedText>
          </View>
          <Pressable
            onPress={() => Share.share({ message: `My live location (Way-Warden SOS): ${liveUrl}` }).catch(() => {})}
            accessibilityRole="button"
            hitSlop={8}>
            <ThemedText type="smallBold" style={{ color: theme.accent }}>
              Share link
            </ThemedText>
          </Pressable>
        </ThemedView>
      )}

      {contactCount > 0 && (
        <Pressable
          onPress={() => {
            setConfirmSafe(false);
            onUpdate();
          }}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: theme.danger, borderColor: theme.danger, opacity: pressed ? 0.8 : 1 },
          ]}>
          <ThemedText type="smallBold" style={{ color: theme.onDanger }}>
            Send location update
          </ThemedText>
        </Pressable>
      )}

      <Pressable
        onPress={() => {
          if (confirmSafe) {
            setConfirmSafe(false);
            onSafe();
          } else {
            setConfirmSafe(true);
          }
        }}
        accessibilityRole="button"
        accessibilityHint="Tap twice to confirm"
        style={({ pressed }) => [
          styles.button,
          { borderColor: theme.border, opacity: pressed ? 0.7 : 1 },
        ]}>
        <ThemedText type="smallBold">
          {confirmSafe
            ? 'Tap again to confirm'
            : contactCount > 0
              ? "I'm safe — end SOS"
              : 'End SOS'}
        </ThemedText>
      </Pressable>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 2,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
    alignSelf: 'stretch',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  dot: { width: 10, height: 10, borderRadius: 5 },
  live: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
  },
  liveText: { flex: 1 },
  button: {
    borderWidth: 2,
    borderRadius: Spacing.three,
    paddingVertical: Spacing.three,
    alignItems: 'center',
    minHeight: 48,
  },
});
