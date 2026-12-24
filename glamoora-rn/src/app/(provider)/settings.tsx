import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View, type ViewStyle } from 'react-native';
import { TopBar } from '../../components/topbar';
import { DeleteAccountCard } from '../../components/deleteaccount';
import { ConfirmSheet } from '../../components/confirm';
import { Btn, Card, LRow, Note, Pill } from '../../components/ui';
import { PayoutAccountForm } from '../../components/payouts';
import { payoutsFor, isHostedBackend, resetDB, setPayoutStatus } from '../../db/core';
import { openLegal } from '../../components/support';
import { useApp } from '../../store';
import { C, R, SERIF } from '../../theme';
import { fmtRM } from '../../utils';

export default function SettingsScreen() {
  const app = useApp();
  const [confirmReset, setConfirmReset] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const u = app.user;
  const p = app.db.profiles.find((x) => x.userId === u?.id);
  const isAdmin = u?.role === 'admin';
  const payouts = p ? payoutsFor(p.id) : [];
  const pendingTotal = payouts.filter((x) => x.status === 'pending').reduce((a, x) => a + x.net, 0);
  const paidTotal = payouts.filter((x) => x.status === 'paid').reduce((a, x) => a + x.net, 0);
  if (!u) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar back title="Settings" sub={p?.displayName} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 , width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Card flush>
          <LRow icon="person-outline" title={u.name} sub={u.email} />
          <LRow icon="call-outline" title="Phone" sub={u.phone || '—'} />
          <LRow icon="business-outline" title="Studio" sub={(p ? p.displayName + ' · ' : '') + (p?.addr || '')} />
        </Card>

        {p ? <PayoutAccountForm providerId={p.id} style={{ marginTop: 14 }} /> : null}

        {p && payouts.length ? (
          <Card flush style={{ marginTop: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 14 }}>
              <Ionicons name="cash-outline" size={16} color={C.brand700} />
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.ink, flex: 1 }}>Earnings</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, padding: 14, paddingBottom: 4 }}>
              <View style={{ flex: 1, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: R.sm, padding: 10 }}>
                <Text style={{ fontSize: 11, color: C.ink3 }}>Pending</Text>
                <Text style={{ fontSize: 15, fontWeight: '700', color: C.ink }}>{fmtRM(pendingTotal)}</Text>
              </View>
              <View style={{ flex: 1, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: R.sm, padding: 10 }}>
                <Text style={{ fontSize: 11, color: C.ink3 }}>Paid out</Text>
                <Text style={{ fontSize: 15, fontWeight: '700', color: C.green }}>{fmtRM(paidTotal)}</Text>
              </View>
            </View>
            <Text style={{ fontSize: 11, color: C.ink3, paddingHorizontal: 14, marginBottom: 6 }}>
              Latest payouts · 10% platform fee deducted · paid out every Friday 8:00 pm · cut-off Friday 12:00 pm
            </Text>
            {payouts.slice(0, 6).map((x) => (
              <LRow
                key={x.id}
                icon={x.status === 'paid' ? 'checkmark-circle-outline' : x.status === 'cancelled' ? 'close-circle-outline' : 'time-outline'}
                title={'Booking ' + (app.db.bookings.find((b) => b.id === x.bookingId)?.ref || '')}
                sub={'Gross ' + fmtRM(x.gross) + ' · fee ' + fmtRM(x.fee)}
                right={
                  isAdmin && x.status === 'pending' ? (
                    <Btn label="Mark paid" variant="b" size="sm" onPress={async () => { await setPayoutStatus(x.id, 'paid'); app.bump(); }} />
                  ) : (
                    <Pill status={x.status === 'paid' ? 'confirmed' : x.status === 'cancelled' ? 'cancelled' : 'pending'} label={x.status === 'paid' ? 'Paid' : x.status === 'cancelled' ? 'Cancelled' : 'Pending'} />
                  )
                }
              />
            ))}
          </Card>
        ) : null}

        <Card flush style={{ marginTop: 14 }}>
          <LRow icon="notifications-outline" title="Notifications" sub="In-app booking alerts" right={<Btn label="View" variant="o" size="sm" onPress={() => router.push('/notifications')} />} />
          <LRow icon="log-out-outline" title="Log out" sub="Switch account" style={{ borderBottomWidth: 0 }} right={<Btn label="Log out" variant="d" size="sm" onPress={() => setLogoutOpen(true)} />} />
        </Card>
        <Card flush style={{ marginTop: 14 }}>
          <LRow icon="shield-checkmark-outline" title="Privacy Policy" sub="How we collect and use your data" right={<Btn label="Open" variant="o" size="sm" onPress={() => openLegal('privacy')} />} />
          <LRow icon="document-text-outline" title="Terms of Service" sub="Rules for using Glamoora" right={<Btn label="Open" variant="o" size="sm" onPress={() => openLegal('terms')} />} />
          <LRow icon="cash-outline" title="Refund Policy" sub="Cancellations and refunds" style={{ borderBottomWidth: 0 }} right={<Btn label="Open" variant="o" size="sm" onPress={() => openLegal('refund')} />} />
        </Card>
        <DeleteAccountCard />
        {!isHostedBackend ? (
          <Card style={{ marginTop: 14, borderColor: C.redBg }}>
            <Text style={{ color: C.red, fontSize: 13.5, fontWeight: '700' }}>Danger zone</Text>
            <Text style={{ color: C.ink3, fontSize: 12.5, marginVertical: 6 }}>
              Reset all demo data (users, bookings, reviews) back to the seed state.
            </Text>
            <Btn label="Reset demo data" variant="d" size="sm" onPress={() => setConfirmReset(true)} />
          </Card>
        ) : null}
        <Note>Glamoora · © {new Date().getFullYear()} Astra Martech Lab (TR0336467-X). All rights reserved.</Note>
      </ScrollView>

      <ConfirmSheet
        visible={logoutOpen}
        title="Log out of Glamoora?"
        body="You will need to log in again to manage your studio, bookings and payouts."
        confirmLabel="Log out"
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => {
          setLogoutOpen(false);
          app.logout();
          router.replace('/auth');
        }}
      />

      {!isHostedBackend && confirmReset ? (
        <View style={{ ...overlay }}>
          <Pressable style={StyleSheet_abs} onPress={() => setConfirmReset(false)} />
          <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: C.bg, borderTopWidth: 1, borderColor: C.line, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, padding: 18, paddingBottom: 30 }}>
            <Text style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600', marginBottom: 10 }}>Reset demo data?</Text>
            <Text style={{ color: C.ink2, fontSize: 13.5, marginBottom: 14 }}>This wipes all changes and restores the original seed data.</Text>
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
}const overlay: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, backgroundColor: 'rgba(28,24,21,0.45)' };
const StyleSheet_abs: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
