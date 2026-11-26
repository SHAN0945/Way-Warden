import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { EMERGENCY_NUMBER, formatSosTime, smsWentOut } from '@/lib/sos';
import type { SosEvent } from '@/stores/sos-store';

const LABEL: Record<SosEvent['kind'], string> = {
  sos: 'SOS alert',
  update: 'Location update',
  safe: "I'm safe",
  call: `Called ${EMERGENCY_NUMBER}`,
};

function detail(e: SosEvent): string {
  if (e.kind === 'call') return e.status === 'failed' ? 'Dialer failed to open' : 'Dialer opened';
  const who = `${e.recipients} contact${e.recipients === 1 ? '' : 's'}`;
  if (e.via === 'live') return 'Live link updated';
  if (e.via === 'server' && e.status === 'sent') return `Texted ${who} automatically`;
  switch (e.status) {
    case 'sent':
      return `Sent to ${who}`;
    case 'unknown':
      return `Prepared for ${who}`;
    case 'cancelled':
      return 'Not sent';
    case 'failed':
      return 'Failed';
  }
}

export function SosHistory({ events }: { events: SosEvent[] }) {
  const theme = useTheme();
  if (events.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <ThemedText type="smallBold">Recent activity</ThemedText>
      <ThemedView type="backgroundElement" style={styles.list}>
        {events.map((e) => {
          const ok = smsWentOut(e.status);
          return (
            <View key={e.id} style={styles.row}>
              <View style={styles.rowText}>
                <ThemedText type="small">{LABEL[e.kind]}</ThemedText>
                <ThemedText
                  type="small"
                  style={{ color: ok ? theme.textSecondary : theme.danger, fontSize: 12 }}>
                  {detail(e)}
                  {ok && e.kind !== 'call' && e.kind !== 'safe' && !e.hadLocation
                    ? ' · no location'
                    : ''}
                </ThemedText>
              </View>
              <ThemedText type="small" themeColor="textSecondary" style={{ fontSize: 12 }}>
                {formatSosTime(new Date(e.at))}
              </ThemedText>
            </View>
          );
        })}
      </ThemedView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  list: { borderRadius: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.two,
    gap: Spacing.two,
  },
  rowText: { flexShrink: 1 },
});
