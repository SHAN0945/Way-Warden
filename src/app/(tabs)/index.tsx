import { Link } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SosActivePanel } from '@/components/sos-active-panel';
import { SosButton } from '@/components/sos-button';
import { SosHistory } from '@/components/sos-history';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing, WebTopInset } from '@/constants/theme';
import { useSos, type SosAction, type SosOutcome } from '@/hooks/use-sos';
import { useTheme } from '@/hooks/use-theme';
import { EMERGENCY_NUMBER } from '@/lib/sos';
import { callEmergencyNumber } from '@/lib/sos-device';
import { useContactsStore } from '@/stores/contacts-store';
import { useSosStore } from '@/stores/sos-store';

const SENDING_TEXT: Record<SosAction, string> = {
  sos: 'Getting your location and sending…',
  update: 'Getting your latest location…',
  safe: "Telling your contacts you're safe…",
};

export default function SosScreen() {
  const theme = useTheme();
  const { phase, start, cancel, sendUpdate, markSafe, reset } = useSos();
  const contacts = useContactsStore((s) => s.contacts);
  const contactsReady = useContactsStore((s) => s.hydrated);
  const activeSince = useSosStore((s) => s.activeSince);
  const history = useSosStore((s) => s.history);
  const liveUrl = useSosStore((s) => s.server?.liveUrl ?? null);
  const liveUpdatedAt = useSosStore((s) => s.liveUpdatedAt);
  const sosReady = useSosStore((s) => s.hydrated);
  const closingLink = useSosStore((s) => s.pendingEnd != null);
  const ready = contactsReady && sosReady;

  return (
    <ThemedView style={styles.fill}>
      <SafeAreaView style={styles.fill} edges={['top']}>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText type="subtitle">Way-Warden</ThemedText>

          <View style={styles.center}>
            {phase.kind === 'countdown' ? (
              <View style={styles.stack}>
                <ThemedText style={[styles.bigNumber, { color: theme.danger }]}>
                  {phase.remaining}
                </ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.centerText}>
                  {contacts.length > 0
                    ? `Alerting ${contacts.length} contact${contacts.length > 1 ? 's' : ''} with your location…`
                    : `Calling ${EMERGENCY_NUMBER}…`}
                </ThemedText>
                <ActionButton label="Cancel" onPress={cancel} color={theme.text} />
              </View>
            ) : phase.kind === 'sending' ? (
              <ThemedText style={styles.centerText}>{SENDING_TEXT[phase.action]}</ThemedText>
            ) : phase.kind === 'done' ? (
              <View style={styles.stack}>
                <OutcomeText outcome={phase.outcome} />
                <ActionButton label="OK" onPress={reset} color={theme.text} />
              </View>
            ) : activeSince != null ? (
              <SosActivePanel
                activeSince={activeSince}
                liveUrl={liveUrl}
                liveUpdatedAt={liveUpdatedAt}
                contactCount={contacts.length}
                onUpdate={sendUpdate}
                onSafe={markSafe}
              />
            ) : (
              <SosButton onTrigger={start} disabled={!ready} />
            )}
          </View>

          {ready && contacts.length === 0 && phase.kind === 'idle' && activeSince == null && (
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="smallBold">No emergency contacts</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                SOS will call {EMERGENCY_NUMBER} directly.{' '}
                <Link href="/contacts">
                  <ThemedText type="small" style={{ color: theme.accent }}>
                    Add a contact
                  </ThemedText>
                </Link>{' '}
                so they get your location too.
              </ThemedText>
            </ThemedView>
          )}

          {closingLink && activeSince == null && (
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="smallBold">Closing your live link…</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Your contacts were told you&apos;re safe, but the server couldn&apos;t be reached to
                stop sharing your last location. Way-Warden will keep trying while it&apos;s open.
              </ThemedText>
            </ThemedView>
          )}

          <ActionButton
            label={`Call ${EMERGENCY_NUMBER} now`}
            onPress={callEmergencyNumber}
            color={theme.danger}
          />

          <SosHistory events={history} />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function OutcomeText({ outcome }: { outcome: SosOutcome }) {
  const theme = useTheme();
  const bad = (text: string) => (
    <ThemedText style={[styles.centerText, { color: theme.danger }]}>{text}</ThemedText>
  );
  const good = (text: string) => <ThemedText style={styles.centerText}>{text}</ThemedText>;

  if (outcome.channel === 'call') {
    return outcome.ok
      ? good(`Opened the dialer for ${EMERGENCY_NUMBER}.`)
      : bad(`Couldn't open the dialer. Dial ${EMERGENCY_NUMBER} manually.`);
  }

  const who = `${outcome.recipients} contact${outcome.recipients > 1 ? 's' : ''}`;

  if (outcome.channel === 'live') {
    return good(`Live location updated. ${who} can see it on their link.`);
  }

  const what = { sos: 'Alert', update: 'Location update', safe: "\"I'm safe\" message" }[outcome.action];
  const noLoc =
    outcome.action !== 'safe' && !outcome.hadLocation
      ? ' Your location was unavailable, so it has no map link.'
      : '';
  const live =
    outcome.action === 'sos' && outcome.live ? ' It includes a live link that follows your location.' : '';

  switch (outcome.status) {
    case 'sent':
      return good(
        outcome.via === 'server'
          ? `${what} texted to ${who} automatically.${live}${noLoc}`
          : `${what} sent to ${who}.${live}${noLoc}`,
      );
    case 'unknown':
      return good(
        `${what} prepared for ${who}. Make sure you tapped Send in your messages app.${live}${noLoc}`,
      );
    case 'cancelled':
      return bad(
        outcome.action === 'safe'
          ? 'Not sent, so your SOS is still active.'
          : `Not sent. Try again or call ${EMERGENCY_NUMBER}.`,
      );
    case 'failed':
      return bad(`This device can't send SMS. Call ${EMERGENCY_NUMBER} or a contact directly.`);
  }
}

function ActionButton({ label, onPress, color }: { label: string; onPress: () => void; color: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.action, { borderColor: color, opacity: pressed ? 0.7 : 1 }]}>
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
    paddingTop: Spacing.three + WebTopInset,
    paddingBottom: BottomTabInset + Spacing.six,
    gap: Spacing.four,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexGrow: 1,
  },
  center: { alignItems: 'center', justifyContent: 'center', minHeight: 300, flexGrow: 1 },
  stack: { alignItems: 'center', gap: Spacing.three, paddingHorizontal: Spacing.three, alignSelf: 'stretch' },
  bigNumber: { fontSize: 96, lineHeight: 110, fontWeight: 800 },
  centerText: { textAlign: 'center' },
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  action: {
    borderWidth: 2,
    borderRadius: Spacing.three,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    minHeight: 48,
    alignSelf: 'stretch',
  },
});
