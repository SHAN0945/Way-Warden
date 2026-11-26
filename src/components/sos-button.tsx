import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

// Web has no native animation module; asking for it only logs a warning.
const NATIVE_DRIVER = Platform.OS !== 'web';

export const HOLD_MS = 1500;
const SIZE = 220;

/**
 * Press-and-hold to trigger, so a pocket tap can't start an SOS.
 * A ring fills while held; letting go early resets it.
 */
export function SosButton({ onTrigger, disabled }: { onTrigger: () => void; disabled?: boolean }) {
  const theme = useTheme();
  const [progress] = useState(() => new Animated.Value(0));
  // The trigger is a plain timer; the ring is decoration only. Whether an SOS
  // fires must not depend on animation-driver behaviour.
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
    },
    [],
  );

  const pressIn = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      progress.stopAnimation();
      progress.setValue(0);
      onTrigger();
    }, HOLD_MS);
    Animated.timing(progress, {
      toValue: 1,
      duration: HOLD_MS,
      easing: Easing.linear,
      useNativeDriver: NATIVE_DRIVER,
    }).start();
  };

  const pressOut = () => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
    progress.stopAnimation();
    Animated.timing(progress, { toValue: 0, duration: 150, useNativeDriver: NATIVE_DRIVER }).start();
  };

  return (
    <Pressable
      disabled={disabled}
      onPressIn={pressIn}
      onPressOut={pressOut}
      accessibilityRole="button"
      accessibilityLabel="SOS. Press and hold to alert your emergency contacts."
      accessibilityHint="Starts a 5 second countdown you can cancel"
      // Screen-reader double-tap can't "hold", so activation starts the countdown
      // directly — the cancellable countdown is the safety net.
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate' && !disabled) onTrigger();
      }}
      style={{ opacity: disabled ? 0.5 : 1 }}>
      <View style={[styles.outer, { borderColor: theme.danger }]}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.fill,
            {
              backgroundColor: theme.danger,
              opacity: 0.25,
              transform: [{ scale: progress }],
            },
          ]}
        />
        <View style={[styles.inner, { backgroundColor: theme.danger }]}>
          <ThemedText style={[styles.label, { color: theme.onDanger }]}>SOS</ThemedText>
          <ThemedText type="small" style={{ color: theme.onDanger }}>
            Hold to alert
          </ThemedText>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  outer: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fill: { ...StyleSheet.absoluteFill, borderRadius: SIZE / 2 },
  inner: {
    width: SIZE - 40,
    height: SIZE - 40,
    borderRadius: (SIZE - 40) / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 48, lineHeight: 56, fontWeight: 800, letterSpacing: 2 },
});
