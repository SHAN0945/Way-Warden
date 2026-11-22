import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { normalizePhone } from '@/lib/phone';
import type { ContactInput } from '@/stores/contacts-store';

const RELATIONS = ['Family', 'Friend', 'Partner', 'Colleague', 'Other'];

type Props = {
  initial?: ContactInput;
  submitLabel: string;
  onSubmit: (input: ContactInput) => { ok: true } | { ok: false; error: string };
  onCancel: () => void;
};

export function ContactForm({ initial, submitLabel, onSubmit, onCancel }: Props) {
  const theme = useTheme();
  const [name, setName] = useState(initial?.name ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [relation, setRelation] = useState(initial?.relation ?? 'Family');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const trimmedName = name.trim();
    if (!trimmedName) return setError('Enter a name.');
    const parsed = normalizePhone(phone);
    if (!parsed.ok) return setError(parsed.error);

    const result = onSubmit({ name: trimmedName, phone: parsed.e164, relation });
    if (!result.ok) setError(result.error);
  };

  const inputStyle = [
    styles.input,
    { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
  ];

  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      <ThemedText type="smallBold">Name</ThemedText>
      <TextInput
        value={name}
        onChangeText={(t) => {
          setName(t);
          setError(null);
        }}
        placeholder="e.g. Priya Sharma"
        placeholderTextColor={theme.textSecondary}
        autoComplete="name"
        style={inputStyle}
        accessibilityLabel="Contact name"
      />

      <ThemedText type="smallBold">Phone</ThemedText>
      <TextInput
        value={phone}
        onChangeText={(t) => {
          setPhone(t);
          setError(null);
        }}
        placeholder="98765 43210 or +44 7700 900123"
        placeholderTextColor={theme.textSecondary}
        keyboardType="phone-pad"
        autoComplete="tel"
        style={inputStyle}
        accessibilityLabel="Contact phone number"
      />

      <ThemedText type="smallBold">Relation</ThemedText>
      <View style={styles.chips}>
        {RELATIONS.map((r) => {
          const selected = r === relation;
          return (
            <Pressable
              key={r}
              onPress={() => setRelation(r)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              style={[
                styles.chip,
                {
                  borderColor: selected ? theme.accent : theme.border,
                  backgroundColor: selected ? theme.accent : 'transparent',
                },
              ]}>
              <ThemedText type="small" style={{ color: selected ? theme.onAccent : theme.text }}>
                {r}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {error && (
        <ThemedText type="small" style={{ color: theme.danger }} accessibilityRole="alert">
          {error}
        </ThemedText>
      )}

      <View style={styles.actions}>
        <Pressable onPress={onCancel} style={[styles.button, { borderColor: theme.border }]}>
          <ThemedText type="smallBold">Cancel</ThemedText>
        </Pressable>
        <Pressable
          onPress={submit}
          style={[styles.button, { backgroundColor: theme.accent, borderColor: theme.accent }]}>
          <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
            {submitLabel}
          </ThemedText>
        </Pressable>
      </View>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.three, borderRadius: Spacing.three, gap: Spacing.two },
  input: {
    borderWidth: 1,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
    marginBottom: Spacing.two,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginBottom: Spacing.two },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.two },
  button: {
    borderWidth: 1,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    minHeight: 44,
    justifyContent: 'center',
  },
});
