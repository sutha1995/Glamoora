import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { C, GLASS } from '../../theme';

const TABS = [
  { name: 'dashboard', icon: 'grid', label: 'Dashboard' },
  { name: 'calendar', icon: 'calendar', label: 'Calendar' },
  { name: 'services', icon: 'layers', label: 'Services' },
  { name: 'hours', icon: 'time', label: 'Hours' },
  { name: 'studio', icon: 'brush', label: 'Studio' },
] as const;

function TabIcon({ base, focused, color }: { base: string; focused: boolean; color: string }) {
  return (
    <View style={{ width: 46, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? C.brand50 : 'transparent' }}>
      <Ionicons name={(focused ? base : `${base}-outline`) as keyof typeof Ionicons.glyphMap} size={19} color={color} />
    </View>
  );
}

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
          height: 62,
          paddingTop: 6,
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
        tabBarActiveTintColor: C.brand,
        tabBarInactiveTintColor: C.ink3,
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600', marginTop: 1 },
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.label,
            tabBarIcon: ({ color, focused }) => <TabIcon base={t.icon} focused={focused} color={color as string} />,
          }}
        />
      ))}
      <Tabs.Screen name="settings" options={{ href: null, headerShown: false }} />
    </Tabs>
  );
}
