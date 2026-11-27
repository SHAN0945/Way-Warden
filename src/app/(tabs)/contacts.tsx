import { Link } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ContactForm } from '@/components/contact-form';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing, WebTopInset } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatPhone } from '@/lib/phone';
import { MAX_CONTACTS, useContactsStore, type EmergencyContact } from '@/stores/contacts-store';

type Mode = { kind: 'list' } | { kind: 'add' } | { kind: 'edit'; contact: EmergencyContact };

export default function ContactsScreen() {
  const theme = useTheme();
  const { contacts, hydrated, add, update, remove, setPrimary } = useContactsStore();
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  // Two-tap delete: Alert.alert doesn't work on web, so confirm inline instead.
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const full = contacts.length >= MAX_CONTACTS;

  return (
    <ThemedView style={styles.fill}>
      <SafeAreaView style={styles.fill} edges={['top']}>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText type="subtitle">Emergency contacts</ThemedText>
          <ThemedText themeColor="textSecondary">
            These people are texted your location, battery level and a live link when you press
            SOS. Save up to {MAX_CONTACTS}.
          </ThemedText>

          {!hydrated ? (
            <ActivityIndicator style={{ marginTop: Spacing.four }} />
          ) : mode.kind === 'add' ? (
            <ContactForm
              submitLabel="Save contact"
              onCancel={() => setMode({ kind: 'list' })}
              onSubmit={(input) => {
                const r = add(input);
                if (r.ok) setMode({ kind: 'list' });
                return r;
              }}
            />
          ) : mode.kind === 'edit' ? (
            <ContactForm
              initial={mode.contact}
              submitLabel="Save changes"
              onCancel={() => setMode({ kind: 'list' })}
              onSubmit={(input) => {
                const r = update(mode.contact.id, input);
                if (r.ok) setMode({ kind: 'list' });
                return r;
              }}
            />
          ) : (
            <>
              {contacts.length === 0 && (
                <ThemedView type="backgroundElement" style={styles.empty}>
                  <ThemedText type="smallBold">No contacts yet</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    Add at least one person you trust. Without a contact, SOS can only call 112.
                  </ThemedText>
                </ThemedView>
              )}

              {contacts.map((c) => (
                <ThemedView key={c.id} type="backgroundElement" style={styles.row}>
                  <View style={styles.rowText}>
                    <View style={styles.nameLine}>
                      <ThemedText type="smallBold">{c.name}</ThemedText>
                      {c.isPrimary && (
                        <View style={[styles.badge, { backgroundColor: theme.accent }]}>
                          <ThemedText type="small" style={{ color: theme.onAccent, fontSize: 12 }}>
                            Primary
                          </ThemedText>
                        </View>
                      )}
                    </View>
                    <ThemedText type="small" themeColor="textSecondary">
                      {formatPhone(c.phone)} · {c.relation}
                    </ThemedText>
                  </View>

                  <View style={styles.rowActions}>
                    {!c.isPrimary && (
                      <RowButton label="Make primary" onPress={() => setPrimary(c.id)} />
                    )}
                    <RowButton
                      label="Edit"
                      onPress={() => {
                        setConfirmDeleteId(null);
                        setMode({ kind: 'edit', contact: c });
                      }}
                    />
                    <RowButton
                      label={confirmDeleteId === c.id ? 'Tap to confirm' : 'Delete'}
                      color={theme.danger}
                      onPress={() => {
                        if (confirmDeleteId === c.id) {
                          remove(c.id);
                          setConfirmDeleteId(null);
                        } else {
                          setConfirmDeleteId(c.id);
                        }
                      }}
                    />
                  </View>
                </ThemedView>
              ))}

              <Pressable
                disabled={full}
                onPress={() => {
                  setConfirmDeleteId(null);
                  setMode({ kind: 'add' });
                }}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.addButton,
                  { backgroundColor: theme.accent, opacity: full ? 0.4 : pressed ? 0.8 : 1 },
                ]}>
                <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
                  {full ? `Limit of ${MAX_CONTACTS} reached` : '+ Add contact'}
                </ThemedText>
              </Pressable>
            </>
          )}
          <Link href="/privacy" style={styles.privacyLink}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.underline}>
              How Way-Warden uses your data
            </ThemedText>
          </Link>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function RowButton({ label, onPress, color }: { label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={8} style={styles.rowButton}>
      <ThemedText type="small" style={color ? { color } : undefined}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  privacyLink: { alignSelf: 'center', marginTop: Spacing.four },
  underline: { textDecorationLine: 'underline' },
  fill: { flex: 1 },
  content: {
    padding: Spacing.three,
    paddingTop: Spacing.three + WebTopInset,
    paddingBottom: BottomTabInset + Spacing.six,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  empty: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.one },
  row: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  rowText: { gap: Spacing.half },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  badge: { borderRadius: 999, paddingHorizontal: Spacing.two },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  rowButton: { paddingVertical: Spacing.one, minHeight: 32, justifyContent: 'center' },
  addButton: {
    borderRadius: Spacing.three,
    paddingVertical: Spacing.three,
    alignItems: 'center',
    minHeight: 48,
  },
});
