import { Stack, useGlobalSearchParams, useRouter, useSegments } from 'expo-router';
import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { AppProvider, useApp } from '../store';
import { C } from '../theme';

/**
 * Route guard.
 *
 * `useSegments()` may include group folders (web deep links yield
 * `['(shared)', 'support']`), so group segments are filtered out below and
 * roles are enforced by the first real URL segment: `['provider', 'p1']` is a
 * customer opening a studio profile and `['admin']` is the console.
 */
const PUBLIC_ROUTES = new Set(['', 'auth', 'reset-password']);
const SHARED_ROUTES = new Set(['notifications', 'support', 'assistant']);
const CUSTOMER_ROUTES = new Set([
  'home', 'discover', 'bookings', 'favourites', 'profile',
  'provider', 'book', 'book-success', 'review', 'onboarding',
]);
const PROVIDER_ROUTES = new Set(['dashboard', 'calendar', 'services', 'hours', 'studio', 'settings', 'onboarding']);
const ADMIN_ROUTES = new Set(['admin']);

function allowedRoutes(role: string): Set<string> {
  if (role === 'provider') return PROVIDER_ROUTES;
  if (role === 'admin') return ADMIN_ROUTES;
  return CUSTOMER_ROUTES;
}

function homeFor(role: string | undefined): '/home' | '/dashboard' | '/admin' | '/auth' {
  if (!role) return '/auth';
  if (role === 'provider') return '/dashboard';
  if (role === 'admin') return '/admin';
  return '/home';
}

function RootNavigator() {
  const { ready, user } = useApp();
  const segments = useSegments() as unknown as string[];
  const params = useGlobalSearchParams() as { reset?: string; code?: string; type?: string };
  const router = useRouter();
  // On web deep links `useSegments()` includes group folders, e.g.
  // `['(shared)', 'support']` — ignore them so `root` is the URL's first real
  // segment (the same value client-side navigation yields).
  const root = segments.find((s) => !s.startsWith('(')) ?? '';
  // Legacy recovery links landed on `/auth?reset=1`; that screen forwards them
  // to `/reset-password`. Keep both public until the reset flow signs out.
  const recovery = root === 'auth' && (params.reset === '1' || params.type === 'recovery' || typeof params.code === 'string');

  useEffect(() => {
    if (!ready) return;
    const role = user?.role;
    const home = homeFor(role);

    if (!role) {
      if (!PUBLIC_ROUTES.has(root) && !SHARED_ROUTES.has(root)) router.replace('/auth');
      return;
    }
    // Signed-in users may open notifications/support/assistant regardless of role.
    if (SHARED_ROUTES.has(root)) return;
    // Password reset links establish a recovery session before the new password
    // is chosen; keep the reset page available until the flow signs out.
    if (root === 'reset-password') return;
    // index + auth hand off to the role's home once a session exists.
    if (PUBLIC_ROUTES.has(root)) {
      if (recovery) return;
      router.replace(home);
      return;
    }
    if (!allowedRoutes(role).has(root)) router.replace(home);
  }, [ready, user, root, recovery, router]);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: C.bg },
        animation: 'default',
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="auth" />
      <Stack.Screen name="reset-password" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="(customer)" />
      <Stack.Screen name="(provider)" />
      {/* (shared) and (admin) have no layout of their own, so their screens are
          hoisted into this navigator as `(shared)/support`, `(admin)/admin`, …
          Declaring the bare group names here would warn about missing routes. */}
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AppProvider>
      <StatusBar style="dark" />
      <RootNavigator />
    </AppProvider>
  );
}
