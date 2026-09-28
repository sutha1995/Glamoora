import { Ionicons } from '@expo/vector-icons';
import { GlassView } from 'expo-glass-effect';
import { router, usePathname } from 'expo-router';
import React from 'react';
import { Image, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { repo } from '../db';
import { useApp } from '../store';
import { C, GLASS } from '../theme';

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
  const u = repo.me();
  const inThread = path.startsWith('/chat') || path === '/messages';
  const unreadMsgs = u ? repo.unreadMessages(u.id) : 0;
  const chat = () =>
    u && !inThread ? (
      <Pressable
        onPress={() => router.push('/messages')}
        style={{ position: 'relative', width: 38, height: 38, borderRadius: 12, backgroundColor: C.brand50, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons name="chatbubble-ellipses-outline" size={19} color={C.plum} />
        {unreadMsgs > 0 && (
          <View
            style={{
              position: 'absolute', top: 4, right: 4, minWidth: 16, height: 16, borderRadius: 8,
              backgroundColor: C.green, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
              borderWidth: 2, borderColor: C.bg,
            }}
          >
            <Text style={{ color: C.white, fontSize: 9.5, fontWeight: '700' }}>{unreadMsgs > 9 ? '9+' : unreadMsgs}</Text>
          </View>
        )}
      </Pressable>
    ) : null;
  const bell = () =>
    u ? (
      <Pressable
        onPress={() => router.push('/notifications')}
        style={{ position: 'relative', width: 38, height: 38, borderRadius: 12, backgroundColor: C.brand50, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons name="notifications-outline" size={20} color={C.plum} />
        {repo.unreadCount(u.id) > 0 && (
          <View
            style={{
              position: 'absolute', top: 4, right: 4, minWidth: 16, height: 16, borderRadius: 8,
              backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
              borderWidth: 2, borderColor: C.bg,
            }}
          >
            <Text style={{ color: C.white, fontSize: 9.5, fontWeight: '700' }}>{repo.unreadCount(u.id) > 9 ? '9+' : repo.unreadCount(u.id)}</Text>
          </View>
        )}
      </Pressable>
    ) : null;
  const signOut = () =>
    u ? (
      <Pressable
        onPress={() => { app.logout(); router.replace('/auth'); }}
        accessibilityRole="button"
        accessibilityLabel="Sign out"
        style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.redBg, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons name="log-out-outline" size={19} color={C.red} />
      </Pressable>
    ) : null;
  const isNative = Platform.OS === 'ios' || Platform.OS === 'android';
  const barContent = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 16 }}>
        {back ? (
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
            style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.brand50, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name="chevron-back" size={20} color={C.plum} />
          </Pressable>
        ) : brand ? (
          <Pressable onPress={() => router.replace('/')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Image source={require('../../assets/images/logo-mark.png')} resizeMode="contain" style={{ height: 30, width: 30 }} />
              <Text style={{ fontFamily: 'serif', letterSpacing: 2.2, fontSize: 13.5, color: C.plum, fontWeight: '600' }}>GLAMOORA</Text>
            </View>
          </Pressable>
        ) : null}
        {title ? (
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: 'serif', fontSize: 16, color: C.plum, flexShrink: 1 }} numberOfLines={1}>{title}</Text>
            {sub ? <Text style={{ fontSize: 11, color: C.ink3 }} numberOfLines={1}>{sub}</Text> : null}
          </View>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {right}
        {chat()}
        {u && path !== '/notifications' && bell()}
        {signOut()}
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
