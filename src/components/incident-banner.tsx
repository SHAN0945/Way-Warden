/** "Incident nearby" banner shown over any tab. */
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing, WebTopInset } from '@/constants/theme';
import { useNow } from '@/hooks/use-now';
import { useTheme } from '@/hooks/use-theme';
import { annotate, describeIncident } from '@/lib/incidents';
import { formatAgo } from '@/lib/sos';
import { useIncidentsStore } from '@/stores/incidents-store';

export function IncidentBanner() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const banner = useIncidentsStore((s) => s.banner);
  const here = useIncidentsStore((s) => s.here);
  const heading = useIncidentsStore((s) => s.heading);
  const dismiss = useIncidentsStore((s) => s.dismissBanner);
  const now = useNow();

  if (!banner || !here) return null;
  const [i] = annotate([banner], here, heading);

  return (
    <View style={[styles.wrap, { top: insets.top + WebTopInset + Spacing.two }]}>
      <View
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[styles.card, { backgroundColor: theme.danger }]}>
        <View style={styles.text}>
          <ThemedText type="smallBold" style={{ color: theme.onDanger }}>
            Reported nearby: {describeIncident(i)}
          </ThemedText>
          <ThemedText type="small" style={{ color: theme.onDanger }}>
            {formatAgo(Math.max(0, now - i.lastReportedAt))}
            {i.reports > 1 ? ` · ${i.reports} reports` : ''}
          </ThemedText>
        </View>
        <View style={styles.actions}>
          <BannerButton
            label="View"
            color={theme.onDanger}
            onPress={() => {
              dismiss();
              router.navigate('/alerts');
            }}
          />
          <BannerButton label="Dismiss" color={theme.onDanger} onPress={dismiss} />
        </View>
      </View>
    </View>
  );
}

function BannerButton({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={8} style={styles.button}>
      <ThemedText type="smallBold" style={{ color, textDecorationLine: 'underline' }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { pointerEvents: 'box-none', position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: Spacing.three, zIndex: 10 },
  card: {
    width: '100%',
    maxWidth: MaxContentWidth,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
  },
  text: { flex: 1, gap: Spacing.half },
  actions: { flexDirection: 'row', gap: Spacing.three },
  button: { minHeight: 32, justifyContent: 'center' },
});
