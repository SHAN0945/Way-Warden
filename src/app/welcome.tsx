/**
 * First run: what Way-Warden does, one trusted contact, and location permission
 * — asked here, calmly, so the first SOS never stops for a permission prompt.
 * Every step can be skipped. Shown until finished, unless contacts already exist.
 */
import * as Location from 'expo-location';
import { Link, router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ContactForm } from '@/components/contact-form';
import { PrimaryButton } from '@/components/primary-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { EMERGENCY_NUMBER } from '@/lib/sos';
import { useContactsStore } from '@/stores/contacts-store';
import { useOnboardingStore } from '@/stores/onboarding-store';

const STEPS = ['intro', 'contact', 'location', 'done'] as const;
type Step = (typeof STEPS)[number];

type LocationState = 'unknown' | 'granted' | 'denied';

export default function WelcomeScreen() {
  const [step, setStep] = useState<Step>('intro');
  const [location, setLocation] = useState<LocationState>('unknown');
  const contactCount = useContactsStore((s) => s.contacts.length);
  const next = () => setStep(STEPS[Math.min(STEPS.indexOf(step) + 1, STEPS.length - 1)]);

  const finish = () => {
    useOnboardingStore.getState().finish();
    router.replace('/');
  };

  return (
    <ThemedView style={styles.fill}>
      <SafeAreaView style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Progress index={STEPS.indexOf(step)} />
          {step === 'intro' && <Intro onNext={next} />}
          {step === 'contact' && <ContactStep onNext={next} />}
          {step === 'location' && <LocationStep state={location} onState={setLocation} onNext={next} />}
          {step === 'done' && <Done contacts={contactCount} location={location} onFinish={finish} />}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function Progress({ index }: { index: number }) {
  const theme = useTheme();
  return (
    <View
      style={styles.progress}
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${index + 1} of ${STEPS.length}`}>
      {STEPS.map((s, i) => (
        <View
          key={s}
          style={[styles.dot, { backgroundColor: i <= index ? theme.accent : theme.border }]}
        />
      ))}
    </View>
  );
}

function Intro({ onNext }: { onNext: () => void }) {
  return (
    <>
      <ThemedText type="title">Way-Warden</ThemedText>
      <ThemedText themeColor="textSecondary">Help from the people you trust, fast.</ThemedText>
      <Point title="Hold SOS for 1.5 seconds">
        You get 5 seconds to cancel. Then your emergency contacts are texted your location and
        battery level. With no contacts saved, it calls {EMERGENCY_NUMBER}.
      </Point>
      <Point title="A live link while you need it">
        The text includes a link that keeps showing where you are until you tap &quot;I&apos;m
        safe&quot;.
      </Point>
      <Point title="Warnings about trouble nearby">
        Turn on nearby alerts to hear about incidents other people reported close to you.
      </Point>
      <ThemedView type="backgroundElement" style={styles.card}>
        <ThemedText type="small">
          Way-Warden doesn&apos;t replace emergency services. If you&apos;re in danger, call{' '}
          {EMERGENCY_NUMBER}.
        </ThemedText>
      </ThemedView>
      <PrimaryButton label="Get started" onPress={onNext} />
      <Link href="/privacy" style={styles.centerLink}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.underline}>
          How Way-Warden uses your data
        </ThemedText>
      </Link>
    </>
  );
}

function Point({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.point}>
      <ThemedText type="smallBold">{title}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {children}
      </ThemedText>
    </View>
  );
}

function ContactStep({ onNext }: { onNext: () => void }) {
  const add = useContactsStore((s) => s.add);
  return (
    <>
      <ThemedText type="subtitle">Add someone you trust</ThemedText>
      <ThemedText themeColor="textSecondary">
        They&apos;ll be texted when you press SOS. You can add up to 5 people and change them any
        time in Contacts.
      </ThemedText>
      <ContactForm
        submitLabel="Save and continue"
        onCancel={onNext}
        onSubmit={(input) => {
          const r = add(input);
          if (r.ok) onNext();
          return r;
        }}
      />
      <SkipLink label="Skip for now" onPress={onNext} />
    </>
  );
}

function LocationStep({
  state,
  onState,
  onNext,
}: {
  state: LocationState;
  onState: (s: LocationState) => void;
  onNext: () => void;
}) {
  const theme = useTheme();
  const ask = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      onState(perm.status === 'granted' ? 'granted' : 'denied');
      if (perm.status === 'granted') onNext();
    } catch {
      onState('denied');
    }
  };
  return (
    <>
      <ThemedText type="subtitle">Allow location</ThemedText>
      <ThemedText themeColor="textSecondary">
        So your SOS text says where you are — and so an SOS never has to stop and ask. Your
        location is only shared when you press SOS, or used to look up reports near you if you
        turn on nearby alerts.
      </ThemedText>
      <PrimaryButton label="Allow location" onPress={ask} />
      {state === 'denied' && (
        <ThemedText type="small" style={{ color: theme.danger }} accessibilityLiveRegion="polite">
          Without location, SOS texts go out without where you are. You can allow it later in
          your device settings.
        </ThemedText>
      )}
      <SkipLink label={state === 'denied' ? 'Continue' : 'Not now'} onPress={onNext} />
    </>
  );
}

function Done({
  contacts,
  location,
  onFinish,
}: {
  contacts: number;
  location: LocationState;
  onFinish: () => void;
}) {
  const todo = [
    contacts === 0 && 'Add an emergency contact in the Contacts tab — until then SOS calls ' + EMERGENCY_NUMBER + '.',
    location !== 'granted' && 'Allow location so SOS texts can include where you are.',
  ].filter((x): x is string => typeof x === 'string');
  return (
    <>
      <ThemedText type="subtitle">{todo.length === 0 ? "You're set" : 'Almost set'}</ThemedText>
      {todo.length === 0 ? (
        <ThemedText themeColor="textSecondary">
          Hold the SOS button when you need help. Nearby alerts are in the Alerts tab.
        </ThemedText>
      ) : (
        todo.map((t) => (
          <ThemedView key={t} type="backgroundElement" style={styles.card}>
            <ThemedText type="small">{t}</ThemedText>
          </ThemedView>
        ))
      )}
      <PrimaryButton label="Go to SOS" onPress={onFinish} />
    </>
  );
}

function SkipLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={onPress} style={styles.centerLink}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.underline}>
        {label}
      </ThemedText>
    </Pressable>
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
  progress: { flexDirection: 'row', gap: Spacing.one, marginBottom: Spacing.two },
  dot: { flex: 1, height: 4, borderRadius: 2 },
  point: { gap: Spacing.half },
  card: { padding: Spacing.three, borderRadius: Spacing.three },
  centerLink: { alignSelf: 'center', paddingVertical: Spacing.two },
  underline: { textDecorationLine: 'underline' },
});
