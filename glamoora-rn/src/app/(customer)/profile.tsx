import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View, type ViewStyle } from 'react-native';
import { LocationSheet } from '../../components/locationsheet';
import { DeleteAccountCard } from '../../components/deleteaccount';
import { ConfirmSheet } from '../../components/confirm';
import { TopBar } from '../../components/topbar';
import { Avatar, Btn, Card, LRow, Note, StatBox } from '../../components/ui';
import { openLegal, openSupportEmail } from '../../components/support';
import { isHostedBackend, resetDB } from '../../db/core';
import { useApp } from '../../store';
import { C, R, SERIF } from '../../theme';
import { fmtRM } from '../../utils';

export default function ProfileScreen() {
  const app = useApp();
  const u = app.user;
  const [confirmReset, setConfirmReset] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [locOpen, setLocOpen] = useState(false);
  if (!u) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  const mine = app.db.bookings.filter((b) => b.customerId === u.id);
  const done = mine.filter((b) => b.status === 'completed');
  const favN = app.db.favourites.filter((f) => f.customerId === u.id).length;
  /** Total price of completed appointments. */
  const spent = done.reduce((sum, b) => sum + b.price, 0);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar title="Profile" sub={u.email} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
          <Avatar name={u.name} size={58} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600' }}>{u.name}</Text>
            <Text style={{ color: C.ink3, fontSize: 12 }}>{u.email}</Text>
            <Text style={{ color: C.ink3, fontSize: 12, marginTop: 2 }}>{u.phone || '—'}</Text>
          </View>
        </Card>

        <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
          <StatBox value={String(mine.length)} label="Bookings" />
          <StatBox value={String(done.length)} label="Completed" />
          <StatBox value={String(favN)} label="Favourites" />
          <StatBox value={fmtRM(spent)} label="Completed value" small />
        </View>

        <Card flush style={{ marginTop: 14 }}>
          <LRow
            icon="location-outline"
            title="Home location"
            sub={`${u.area} · distances and "near me" are measured from here`}
            right={<Btn label="Change" variant="o" size="sm" onPress={() => setLocOpen(true)} />}
          />
          <LRow
            icon="mail-outline"
            title="Customer service"
            sub="Email us at info@astramartechlab.com"
            right={<Btn label="Email" variant="o" size="sm" onPress={() => openSupportEmail('Glamoora support request')} />}
          />
          <LRow
            icon="notifications-outline"
            title="Notifications"
            sub="Booking updates & reminders"
            right={<Btn label="View" variant="o" size="sm" onPress={() => router.push('/notifications')} />}
          />
          {u.role === 'admin' ? (
            <LRow
              icon="shield-checkmark-outline"
              title="Admin console"
              sub="Manage providers, categories & bookings"
              right={<Btn label="Open" variant="p" size="sm" onPress={() => router.replace('/admin')} />}
            />
          ) : null}
          <LRow
            icon="log-out-outline"
            title="Log out"
            sub="Switch account"
            style={{ borderBottomWidth: 0 }}
            right={<Btn label="Log out" variant="d" size="sm" onPress={() => setLogoutOpen(true)} />}
          />
        </Card>

        <Card flush style={{ marginTop: 14 }}>
          <LRow
            icon="shield-checkmark-outline"
            title="Privacy Policy"
            sub="How we collect and use your data"
            right={<Btn label="Open" variant="o" size="sm" onPress={() => openLegal('privacy')} />}
          />
          <LRow
            icon="document-text-outline"
            title="Terms of Service"
            sub="Rules for using Glamoora"
            right={<Btn label="Open" variant="o" size="sm" onPress={() => openLegal('terms')} />}
          />
          <LRow
            icon="cash-outline"
            title="Refund Policy"
            sub="Cancellations and refunds"
            style={{ borderBottomWidth: 0 }}
            right={<Btn label="Open" variant="o" size="sm" onPress={() => openLegal('refund')} />}
          />
        </Card>

        <DeleteAccountCard />

        {!isHostedBackend ? (
          <Card style={{ marginTop: 14, borderColor: C.redBg }}>
            <Text style={{ color: C.red, fontSize: 13.5, fontWeight: '700' }}>Demo data</Text>
            <Text style={{ color: C.ink3, fontSize: 12.5, marginVertical: 6 }}>
              Restore every account, booking and review to the original seed. Useful before a demo run.
            </Text>
            <Btn label="Reset demo data" variant="d" size="sm" onPress={() => setConfirmReset(true)} />
          </Card>
        ) : null}

        <Note>Glamoora · © {new Date().getFullYear()} Astra Martech Lab (TR0336467-X). All rights reserved.</Note>
      </ScrollView>

      {locOpen ? <LocationSheet onClose={() => setLocOpen(false)} /> : null}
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

      {!isHostedBackend && confirmReset ? (
        <View style={overlay}>
          <Pressable style={abs} onPress={() => setConfirmReset(false)} />
          <View style={sheet}>
            <Text style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600', marginBottom: 10 }}>Reset demo data?</Text>
            <Text style={{ color: C.ink2, fontSize: 13.5, marginBottom: 14 }}>
              This wipes every change made in this session and restores the original seed data. You will be signed out.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn label="Cancel" variant="o" size="sm" block onPress={() => setConfirmReset(false)} />
              <Btn
                label="Reset everything"
                variant="d"
                size="sm"
                block
                onPress={async () => {
                  await resetDB();
                  setConfirmReset(false);
                  app.logout();
                  app.bump();
                  router.replace('/');
                }}
              />
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const overlay: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, backgroundColor: 'rgba(28,24,21,0.45)' };
const abs: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
const sheet: ViewStyle = {
  position: 'absolute',
  bottom: 0,
  left: 0,
  right: 0,
  backgroundColor: C.bg,
  borderTopWidth: 1,
  borderColor: C.line,
  borderTopLeftRadius: R.xl,
  borderTopRightRadius: R.xl,
  padding: 18,
  paddingBottom: 30,
};
