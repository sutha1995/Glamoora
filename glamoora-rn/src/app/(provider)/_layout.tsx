import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { C, GLASS } from '../../theme';

const TABS = [
  { name: 'dashboard', icon: 'grid', label: 'Dashboard' },
  { name: 'calendar', icon: 'calendar', label: 'Calendar' },
  { name: 'services', icon: 'layers', label: 'Services' },
  { name: 'hours', icon: 'time', label: 'Hours' },
  { name: 'studio', icon: 'brush', label: 'Studio' },
] as const;

const isNative = Platform.OS === 'ios' || Platform.OS === 'android';

export default function ProviderLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: isNative ? 'transparent' : GLASS.navBg,
          borderTopColor: GLASS.navBorder,
          borderTopWidth: 1,
          height: 60,
          ...(isNative ? {} : { backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }),
        },
        tabBarBackground: isNative
          ? () => {
              // Lazy require: expo-glass-effect is native-only and must never
              // load in the web bundle.
              // eslint-disable-next-line @typescript-eslint/no-require-imports -- native-only module, loaded only inside this native-only callback
              const { GlassView } = require('expo-glass-effect');
              return (
                <GlassView
                  glassEffectStyle="regular"
                  tintColor={GLASS.navBg}
                  colorScheme="light"
                  style={StyleSheet.absoluteFill}
                />
              );
            }
          : undefined,
        tabBarActiveTintColor: C.brand700,
        tabBarInactiveTintColor: C.ink3,
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600' },
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{ tabBarIcon: ({ color, size }) => <Ionicons name={t.icon as never} size={size} color={color} /> }}
        />
      ))}
      <Tabs.Screen name="settings" options={{ href: null, headerShown: false }} />
    </Tabs>
  );
}
