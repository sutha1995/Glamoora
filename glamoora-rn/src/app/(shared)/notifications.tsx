import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { TopBar } from '../../components/topbar';
import { Btn, Empty } from '../../components/ui';
import { markAllNotifsRead, markNotifRead } from '../../db/core';
import { useApp } from '../../store';
import { C, R } from '../../theme';
import { timeAgo } from '../../utils';
import type { Notif } from '../../types';

const ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  booking_new: 'add',
  booking_confirmed: 'checkmark',
  booking_rejected: 'close',
  booking_cancelled: 'close',
  booking_completed: 'checkmark-done',
  review: 'star',
  review_reminder: 'create',
  verification: 'shield-checkmark',
  verification_request: 'shield-outline',
  report: 'flag',
  visit_event: 'trail-sign-outline',
  visit_tracking: 'navigate',
};

export default function NotifsScreen() {
  const app = useApp();
  const u = app.user;
  const [openId, setOpenId] = useState<string | null>(null);
  if (!u) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  const ns = app.db.notifs.filter((n) => n.userId === u.id).sort((a, b) => b.createdAt - a.createdAt);
  const unread = ns.filter((n) => !n.read).length;
  const open = ns.find((n) => n.id === openId) || null;

  const readOne = async (n: Notif) => {
    setOpenId(n.id);
    if (n.read) return;
    const res = await markNotifRead(n.id);
    if (res.err) {
      app.showToast(res.err);
      return;
    }
    app.bump();
  };

  const readAll = async () => {
    const res = await markAllNotifsRead(u.id);
    if (res.err) {
      app.showToast(res.err);
      return;
    }
    app.bump();
    app.showToast('All notifications marked read');
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar back title="Notifications" sub={u.name} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 , width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        {ns.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <Text style={{ color: C.ink3, fontSize: 12 }}>{unread} new</Text>
            <Btn label="Mark all read" variant="o" size="xs" onPress={() => void readAll()} />
          </View>
        ) : null}
        {ns.length ? (
          ns.map((n) => (
            <Pressable
              key={n.id}
              onPress={() => void readOne(n)}
              accessibilityRole="button"
              accessibilityLabel={`Open notification: ${n.title}`}
              style={{ flexDirection: 'row', gap: 11, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line, alignItems: 'flex-start' }}
            >
              <View style={{ width: 36, height: 36, borderRadius: R.md, backgroundColor: n.read ? C.brand50 : C.brand, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Ionicons name={ICON[n.type] || 'notifications'} size={17} color={n.read ? C.brand700 : C.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, color: C.ink, fontWeight: '700' }}>{n.title}</Text>
                <Text style={{ fontSize: 12, color: C.ink2, marginTop: 1 }} numberOfLines={2}>{n.msg}</Text>
                <Text style={{ color: C.ink3, fontSize: 10.5, marginTop: 3 }}>{timeAgo(n.createdAt)}</Text>
              </View>
              {n.read ? null : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.brand, marginTop: 6 }} />}
            </Pressable>
          ))
        ) : (
          <Empty icon="notifications-outline" title="All caught up" text="Booking updates and reminders will appear here." />
        )}
      </ScrollView>
      <Modal transparent visible={!!open} animationType="fade" onRequestClose={() => setOpenId(null)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(28,24,21,0.35)', justifyContent: 'center', padding: 20 }} onPress={() => setOpenId(null)}>
          {open ? (
            <Pressable onPress={() => {}} style={{ width: '100%', maxWidth: 440, alignSelf: 'center', backgroundColor: C.white, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 18, boxShadow: '0 14px 30px -12px rgba(28,24,21,0.38)' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <View style={{ width: 36, height: 36, borderRadius: R.md, backgroundColor: C.brand50, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Ionicons name={ICON[open.type] || 'notifications'} size={18} color={C.brand700} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, color: C.ink, fontWeight: '700' }}>{open.title}</Text>
                  <Text style={{ color: C.ink3, fontSize: 10.5, marginTop: 2 }}>{timeAgo(open.createdAt)}</Text>
                </View>
              </View>
              <Text style={{ fontSize: 13.5, color: C.ink2, lineHeight: 20 }}>{open.msg}</Text>
              <View style={{ marginTop: 16 }}>
                <Btn label="Done" variant="p" size="sm" block onPress={() => setOpenId(null)} />
              </View>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>
    </View>
  );
}
