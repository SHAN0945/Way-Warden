/**
 * Shown by Expo Router's ErrorBoundary when a screen crashes. In a safety app a
 * crash must never leave someone without a way to get help, so this always
 * offers the emergency call.
 *
 * Deliberately minimal: plain React Native, no stores or app components — any of
 * those could be what broke.
 */
import type { ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Linking, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { EMERGENCY_NUMBER } from '@/lib/sos';

export function CrashScreen({ error, retry }: ErrorBoundaryProps) {
  const c = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];

  // A crash during startup would otherwise sit behind the splash screen.
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  return (
    <View style={[styles.fill, { backgroundColor: c.background }]}>
      <View style={styles.box} accessibilityRole="alert">
        <Text style={[styles.title, { color: c.text }]}>Something went wrong</Text>
        <Text style={[styles.body, { color: c.textSecondary }]}>
          Way-Warden hit an error. If you need help right now, call {EMERGENCY_NUMBER}.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => Linking.openURL(`tel:${EMERGENCY_NUMBER}`).catch(() => {})}
          style={({ pressed }) => [styles.button, { backgroundColor: c.danger, opacity: pressed ? 0.8 : 1 }]}>
          <Text style={[styles.buttonText, { color: c.onDanger }]}>Call {EMERGENCY_NUMBER}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={retry}
          style={({ pressed }) => [styles.button, styles.outline, { borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}>
          <Text style={[styles.buttonText, { color: c.text }]}>Try again</Text>
        </Pressable>
        {__DEV__ && <Text style={[styles.detail, { color: c.textSecondary }]}>{error.message}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  box: { width: '100%', maxWidth: 480, gap: 16 },
  title: { fontSize: 24, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 22 },
  button: { borderRadius: 16, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  outline: { borderWidth: 1 },
  buttonText: { fontSize: 17, fontWeight: '700' },
  detail: { fontSize: 12, fontFamily: 'monospace' },
});
