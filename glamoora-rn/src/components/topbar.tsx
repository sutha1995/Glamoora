import { Ionicons } from '@expo/vector-icons';
import { GlassView } from 'expo-glass-effect';
import { router, usePathname } from 'expo-router';
import React, { useState } from 'react';
import { Image, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { repo } from '../db';
import { useApp } from '../store';
import { C, GLASS, R, SERIF } from '../theme';
import { ConfirmSheet } from './confirm';

function IconButton({
  icon, onPress, a11y, tone = 'plain', badge,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  a11y: string;
  tone?: 'plain' | 'danger';
  badge?: React.ReactNode;
}) {
  const danger = tone === 'danger';
  return (
    <Pressable
      accessibilityLabel={a11y}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        position: 'relative',
        width: 40,
        height: 40,
        borderRadius: R.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: danger ? C.redBg : C.white,
        borderWidth: 1,
        borderColor: danger ? 'transparent' : C.line,
        opacity: pressed ? 0.75 : 1,
        transform: [{ scale: pressed ? 0.94 : 1 }],
        boxShadow: danger ? undefined : '0 1px 2px rgba(28,24,21,0.04)',
      })}
    >
      <Ionicons name={icon} size={19} color={danger ? C.red : C.ink} />
      {badge}
    </Pressable>
  );
}

export function TopBar({
  back, title, sub, brand, right,
}: {
  back?: boolean;
  title?: string;
  sub?: string;
  brand?: boolean;
  right?: React.ReactNode;
}) {
  const path = usePathname();
  const app = useApp();
  const [logoutOpen, setLogoutOpen] = useState(false);
  const u = repo.me();
  const support = () =>
    u && path !== '/support' ? (
      <IconButton icon="mail-outline" a11y="Customer service" onPress={() => router.push('/support')} />
    ) : null;
  const bell = () => {
    if (!u) return null;
    const count = repo.unreadCount(u.id);
    return (
      <IconButton
        icon="notifications-outline"
        a11y="Notifications"
        onPress={() => router.push('/notifications')}
        badge={count > 0 ? (
          <View
            style={{
              position: 'absolute', top: 4, right: 4, minWidth: 16, height: 16, borderRadius: 8,
              backgroundColor: C.rose, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
              borderWidth: 2, borderColor: C.bg,
            }}
          >
            <Text style={{ color: C.white, fontSize: 9.5, fontWeight: '700' }}>{count > 9 ? '9+' : count}</Text>
          </View>
        ) : undefined}
      />
    );
  };
  const signOut = () =>
    u ? (
      <IconButton
        icon="log-out-outline"
        a11y="Sign out"
        tone="danger"
        onPress={() => setLogoutOpen(true)}
      />
    ) : null;

  const isNative = Platform.OS === 'ios' || Platform.OS === 'android';
  const barContent = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 16 }}>
      {back ? (
        <IconButton icon="chevron-back" a11y="Go back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
      ) : brand ? (
        <Pressable onPress={() => router.replace('/')}>
          <Image source={require('../../assets/images/logo-word-tail.png')} resizeMode="contain" style={{ height: 30, width: 81 }} />
        </Pressable>
      ) : null}
      {title ? (
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: SERIF, fontSize: 17, color: C.ink, flexShrink: 1, letterSpacing: -0.2 }} numberOfLines={1}>{title}</Text>
          {sub ? <Text style={{ fontSize: 11.5, color: C.ink3 }} numberOfLines={1}>{sub}</Text> : null}
        </View>
      ) : (
        <View style={{ flex: 1 }} />
      )}
      {right}
      {support()}
      {u && path !== '/notifications' && bell()}
      {signOut()}
      <ConfirmSheet
        visible={logoutOpen}
        title="Log out of Glamoora?"
        body="You will need to log in again to see your bookings, messages and favourites."
        confirmLabel="Log out"
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => {
          setLogoutOpen(false);
          app.logout();
          router.replace('/auth');
        }}
      />
    </View>
  );

  if (isNative) {
    return (
      <SafeAreaView edges={['top']} style={{ overflow: 'hidden' }}>
        <GlassView
          glassEffectStyle="regular"
          tintColor={GLASS.navBg}
          colorScheme="light"
          style={{ borderBottomWidth: 1, borderBottomColor: GLASS.navBorder }}
        >
          {barContent}
        </GlassView>
      </SafeAreaView>
    );
  }

  // Web fallback — backdrop-filter via style prop
  return (
    <SafeAreaView
      edges={['top']}
      style={{
        backgroundColor: GLASS.navBg,
        borderBottomWidth: 1,
        borderBottomColor: GLASS.navBorder,
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
      } as any}
    >
      {barContent}
    </SafeAreaView>
  );
}
