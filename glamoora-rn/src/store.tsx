import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { C } from './theme';
import { repo } from './db';
import type { AnalyticsEventName, DB } from './types';

interface AppCtx {
  ready: boolean;
  db: DB;
  user: ReturnType<typeof repo.me>;
  version: number;
  bump: () => void;
  /** Fire a product-analytics event (PRD §16). Safe to call from any screen. */
  track: (name: AnalyticsEventName, meta?: Record<string, string | number | boolean>, ids?: { providerId?: string; bookingId?: string }) => void;
  login: (email: string, pass: string) => Promise<string | null>;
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
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    (async () => {
      await repo.init();
      setReady(true);
      SplashScreen.hideAsync().catch(() => {});
    })();
  }, []);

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
    () => ({ ready, db: repo.snapshot(), user: repo.me(), version, bump, track, login, logout, register, toast, showToast }),
    [ready, version, toast, bump, track, login, logout, register, showToast]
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
