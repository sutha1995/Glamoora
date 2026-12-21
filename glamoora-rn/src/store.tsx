import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SplashScreen from 'expo-splash-screen';
import { C } from './theme';
import { repo } from './db';
import type { AnalyticsEventName, DB } from './types';

/** Marks an in-flight/completed OAuth round-trip across web redirects and app switches. */
const OAUTH_MARKER = 'glamoora.oauth.started';
const OAUTH_WINDOW_MS = 30 * 60 * 1000;

interface AppCtx {
  ready: boolean;
  db: DB;
  user: ReturnType<typeof repo.me>;
  version: number;
  bump: () => void;
  /** Fire a product-analytics event (PRD §16). Safe to call from any screen. */
  track: (name: AnalyticsEventName, meta?: Record<string, string | number | boolean>, ids?: { providerId?: string; bookingId?: string }) => void;
  login: (email: string, pass: string) => Promise<string | null>;
  loginWithGoogle: () => Promise<{ err: string | null; pending: boolean }>;
  requestPasswordReset: (email: string) => Promise<string | null>;
  preparePasswordReset: (code?: string) => Promise<string | null>;
  updatePassword: (pass: string) => Promise<string | null>;
  becomeProvider: (args: { biz: string; bio: string; phone: string; area: string; cats: string[] }) => Promise<string | null>;
  oauthOnboardingPending: boolean;
  finishOAuthOnboarding: () => void;
  logout: () => void;
  register: (args: {
    role: 'customer' | 'provider';
    name: string;
    email: string;
    phone: string;
    pass: string;
    biz?: string;
    bio?: string;
    area?: string;
    cats?: string[];
  }) => Promise<string | null>;
  toast: string | null;
  showToast: (msg: string) => void;
}

const Ctx = createContext<AppCtx>(null as unknown as AppCtx);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [oauthPending, setOauthPending] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const detectOAuthOnboarding = useCallback(async (): Promise<boolean> => {
    try {
      const raw = await AsyncStorage.getItem(OAUTH_MARKER);
      if (!raw) {
        setOauthPending(false);
        return false;
      }
      const startedAt = Number(raw);
      const me = repo.me();
      // New account only: the profile was created around the moment the Google
      // flow started. Returning accounts skip onboarding and clear the marker.
      const fresh =
        !!me &&
        Number.isFinite(startedAt) &&
        startedAt > 0 &&
        Date.now() - startedAt < OAUTH_WINDOW_MS &&
        Math.abs(me.createdAt - startedAt) < OAUTH_WINDOW_MS;
      if (fresh) {
        setOauthPending(true);
        return true;
      }
      await AsyncStorage.removeItem(OAUTH_MARKER);
      setOauthPending(false);
      return false;
    } catch {
      setOauthPending(false);
      return false;
    }
  }, []);

  useEffect(() => {
    (async () => {
      await repo.init();
      await detectOAuthOnboarding();
      setReady(true);
      SplashScreen.hideAsync().catch(() => {});
    })();
  }, [detectOAuthOnboarding]);

  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2400);
  }, []);

  const login = useCallback(
    async (email: string, pass: string): Promise<string | null> => {
      const err = await repo.signIn(email, pass);
      if (!err) bump();
      return err;
    },
    [bump]
  );

  const loginWithGoogle = useCallback(
    async (): Promise<{ err: string | null; pending: boolean }> => {
      try {
        await AsyncStorage.setItem(OAUTH_MARKER, String(Date.now()));
      } catch {
        /* marker is best-effort */
      }
      const err = await repo.signInWithGoogle();
      if (Platform.OS === 'web') {
        // Success navigates the browser to Google; the marker is consumed when
        // the callback lands back on the app. Only a pre-redirect error clears it.
        if (err) await AsyncStorage.removeItem(OAUTH_MARKER).catch(() => {});
        return { err, pending: false };
      }
      if (err) {
        await AsyncStorage.removeItem(OAUTH_MARKER).catch(() => {});
        return { err, pending: false };
      }
      const pending = await detectOAuthOnboarding();
      bump();
      return { err: null, pending };
    },
    [bump, detectOAuthOnboarding]
  );

  const requestPasswordReset = useCallback(
    async (email: string): Promise<string | null> => repo.requestPasswordReset(email),
    []
  );

  const preparePasswordReset = useCallback(
    async (code?: string): Promise<string | null> => {
      const err = await repo.preparePasswordReset(code);
      if (!err) bump();
      return err;
    },
    [bump]
  );

  const updatePassword = useCallback(
    async (pass: string): Promise<string | null> => {
      const err = await repo.updatePassword(pass);
      if (!err) bump();
      return err;
    },
    [bump]
  );

  const finishOAuthOnboarding = useCallback(() => {
    AsyncStorage.removeItem(OAUTH_MARKER).catch(() => {});
    setOauthPending(false);
    bump();
  }, [bump]);

  const becomeProvider = useCallback(
    async (args: { biz: string; bio: string; phone: string; area: string; cats: string[] }): Promise<string | null> => {
      const err = await repo.becomeProvider(args);
      if (!err) {
        await AsyncStorage.removeItem(OAUTH_MARKER).catch(() => {});
        setOauthPending(false);
        bump();
      }
      return err;
    },
    [bump]
  );

  const logout = useCallback(() => {
    repo.setSession(null);
    bump();
  }, [bump]);

  const track = useCallback(
    (name: AnalyticsEventName, meta?: Record<string, string | number | boolean>, ids?: { providerId?: string; bookingId?: string }) => {
      try {
        repo.track({ name, meta, providerId: ids?.providerId, bookingId: ids?.bookingId });
      } catch {
        /* telemetry must never break a user action */
      }
    },
    []
  );

  const register = useCallback(
    async (args: {
      role: 'customer' | 'provider';
      name: string;
      email: string;
      phone: string;
      pass: string;
      biz?: string;
      bio?: string;
      area?: string;
      cats?: string[];
    }): Promise<string | null> => {
      const err = await repo.signUp(args);
      if (!err) bump();
      return err;
    },
    [bump]
  );

  const value = useMemo<AppCtx>(
    () => ({
      ready, db: repo.snapshot(), user: repo.me(), version, bump, track, login, loginWithGoogle,
      requestPasswordReset, preparePasswordReset, updatePassword,
      becomeProvider, oauthOnboardingPending: oauthPending, finishOAuthOnboarding, logout, register,
      toast, showToast,
    }),
    [ready, version, toast, bump, track, login, loginWithGoogle, requestPasswordReset, preparePasswordReset, updatePassword, becomeProvider, oauthPending, finishOAuthOnboarding, logout, register, showToast]
  );

  return (
    <Ctx.Provider value={value}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        {children}
        {!ready && (
          <View style={styles.splashLoader}>
            <ActivityIndicator color={C.white} size="large" />
          </View>
        )}
        {toast && (
          <View style={styles.toast}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        )}
      </View>
    </Ctx.Provider>
  );
}

export function useApp() {
  return useContext(Ctx);
}

const styles = StyleSheet.create({
  splashLoader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: C.brand,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  toast: {
    position: 'absolute',
    bottom: 92,
    alignSelf: 'center',
    backgroundColor: C.plum,
    borderRadius: 13,
    paddingHorizontal: 18,
    paddingVertical: 11,
    maxWidth: '90%',
    zIndex: 1000,
  },
  toastText: { color: C.white, fontSize: 13, fontWeight: '600', textAlign: 'center' },
});
