// First: defines the background location task at module load (needed when the
// OS relaunches the app in the background with no screen).
import '@/tasks/background-location';

import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { CrashScreen } from '@/components/crash-screen';
// Not react-native's: on web this one reports 'light' until hydration, matching
// the server render (otherwise dark-mode visitors get a hydration mismatch).
import { useColorScheme } from '@/hooks/use-color-scheme';

SplashScreen.preventAutoHideAsync();

/**
 * Catches a crash in any screen that has no boundary of its own (Expo Router
 * uses the nearest parent's) and still offers the emergency call.
 */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <CrashScreen {...props} />;
}

/**
 * Root: the app's tabs, plus /live/[id] — the page emergency contacts open from
 * the SOS text. It lives outside (tabs) so contacts never see the app's tab bar.
 */
export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      <Stack screenOptions={{ headerShown: false }} />
    </ThemeProvider>
  );
}
