import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { C, GLASS } from '../../theme';

const TABS = [
  { name: 'home', icon: 'home', label: 'Home' },
  { name: 'discover', icon: 'compass', label: 'Discover' },
  { name: 'bookings', icon: 'calendar', label: 'Bookings' },
  { name: 'favourites', icon: 'heart', label: 'Favourites' },
  { name: 'profile', icon: 'person', label: 'Profile' },
] as const;

function TabIcon({ base, focused, color }: { base: string; focused: boolean; color: string }) {
  return (
    <View style={{ width: 46, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? C.brand50 : 'transparent' }}>
      <Ionicons name={(focused ? base : `${base}-outline`) as keyof typeof Ionicons.glyphMap} size={20} color={color} />
    </View>
  );
}

// Native uses expo-glass-effect via tabBarBackground; web uses backdrop-filter.
const isNative = Platform.OS === 'ios' || Platform.OS === 'android';

export default function CustomerLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: isNative ? 'transparent' : GLASS.navBg,
          borderTopColor: GLASS.navBorder,
          borderTopWidth: 1,
          height: 66,
          paddingTop: 7,
          // Web frosted glass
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
        tabBarLabelStyle: { fontSize: 10.5, fontWeight: '600', marginTop: 1 },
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
      <Tabs.Screen name="provider/[id]" options={{ href: null, headerShown: false }} />
      <Tabs.Screen name="book/[id]" options={{ href: null, headerShown: false }} />
      <Tabs.Screen name="book-success/[id]" options={{ href: null, headerShown: false }} />
      <Tabs.Screen name="review/[id]" options={{ href: null, headerShown: false }} />
      <Tabs.Screen name="track/[id]" options={{ href: null, headerShown: false }} />
    </Tabs>
  );
}
