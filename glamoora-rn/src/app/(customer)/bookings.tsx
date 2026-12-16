import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { TopBar } from '../../components/topbar';
import { Avatar, Btn, Card, Chip, Empty, Pill, Row, Seg } from '../../components/ui';
import { PayLogos } from '../../components/paylogo';
import { profileOf, serviceOf, setBookingStatus, setPaymentStatus } from '../../db/core';
import { hitpayConfigured, startCheckout } from '../../payments/hitpay';
import { methodsForCheckout } from '../../payments/methods';
import { useApp } from '../../store';
import { C, R, SERIF } from '../../theme';
import { fmtDate, fmtRM, todayISO } from '../../utils';

type Tab = 'upcoming' | 'completed' | 'cancelled';

const CANCEL_REASONS = [
  'Plans changed',
  'Booked by mistake',
  'Found another professional',
  'Price or timing no longer works',
  'Other',
];

const REFUND_REASONS = [
  'Service not as described',
  'Cancelled by the studio',
  'Paid by mistake',
  'Duplicate payment',
  'Other',
];

export default function BookingsScreen() {
  const app = useApp();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState<string | null>(null);
  const [otherReason, setOtherReason] = useState('');
  const closeCancel = () => {
    setConfirmCancel(null);
    setCancelReason(null);
    setOtherReason('');
  };
  const [payTarget, setPayTarget] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState<string | null>(null);
  const [refundOther, setRefundOther] = useState('');
  const closeRefund = () => {
    setRefundTarget(null);
    setRefundReason(null);
    setRefundOther('');
  };
  const u = app.user;
  if (!u) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  const list = app.db.bookings
    .filter((b) => b.customerId === u.id)
    .filter((b) => {
      if (tab === 'upcoming') return ['pending', 'confirmed'].includes(b.status) && b.date >= todayISO();
      if (tab === 'completed') return ['completed', 'no_show'].includes(b.status);
      return ['cancelled', 'rejected'].includes(b.status);
    })
    .sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')) * (tab === 'upcoming' ? 1 : -1));

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar title="My bookings" sub={u.name} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 , width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Seg
          options={[
            { key: 'upcoming', label: 'Upcoming' },
            { key: 'completed', label: 'Completed' },
            { key: 'cancelled', label: 'Cancelled' },
          ]}
          value={tab}
          onChange={(k) => setTab(k as Tab)}
          style={{ marginBottom: 16 }}
        />
        {list.length ? (
          list.map((b) => {
            const s = serviceOf(b.serviceId);
            const p = profileOf(b.providerId);
            const reviewed = app.db.reviews.find((r) => r.bookingId === b.id);
            return (
              <Card key={b.id} style={{ marginBottom: 11 }}>
                <Row style={{ gap: 10 }}>
                  {p ? <Avatar name={p.displayName} size={42} uri={p.photo || undefined} /> : null}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 14, color: C.ink, fontWeight: '700' }} numberOfLines={1}>{s?.name || 'Service'}</Text>
                    <Text style={{ fontSize: 12, color: C.ink3 }} numberOfLines={1}>{p?.displayName}</Text>
                  </View>
                  <Pill status={b.status} />
                </Row>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: R.sm, padding: 9, paddingHorizontal: 10, marginTop: 9 }}>
                  <Meta icon="calendar-outline" text={fmtDate(b.date)} />
                  <Meta icon="time-outline" text={b.start || '—'} />
                  <Meta icon="wallet-outline" text={fmtRM(b.price)} />
                  <Meta icon="location-outline" text={(b.location || '').split(',')[0]} />
                </View>
                <Text style={{ fontSize: 11, color: C.ink3, marginTop: 7 }}>Ref {b.ref} · {b.payment}</Text>
                {['pending', 'confirmed'].includes(b.status) ? (
                  <Text style={{ fontSize: 11, color: C.ink3, marginTop: 3 }}>
                    Free cancellation any time before your appointment — the slot is released instantly.
                  </Text>
                ) : null}
                <View style={{ flexDirection: 'row', gap: 7, marginTop: 8 }}>
                  {b.paymentStatus === 'unpaid' && ['confirmed', 'completed'].includes(b.status) && (
                    <Btn label="Pay now (mock)" variant="p" size="sm" block onPress={() => setPayTarget(b.id)} />
                  )}
                  {b.paymentStatus === 'mock_paid' && (
                    <Btn label="Refund (mock)" variant="d" size="sm" block onPress={() => { setRefundTarget(b.id); setRefundReason(null); setRefundOther(''); }} />
                  )}
                  {['pending', 'confirmed'].includes(b.status) && (
                    <Btn label="Cancel" variant="d" size="sm" block onPress={() => setConfirmCancel(b.id)} />
                  )}
                  {b.status === 'completed' && !reviewed && (
                    <Btn label="Leave review" variant="p" size="sm" block onPress={() => router.push({ pathname: '/review/[id]', params: { id: b.id } })} />
                  )}
                  {b.status === 'completed' && reviewed && (
                    <View style={{ flex: 1, alignItems: 'center', backgroundColor: C.ink, borderRadius: R.sm, paddingVertical: 8 }}>
                      <Text style={{ color: C.white, fontSize: 12, fontWeight: '700' }}>Reviewed ★ {reviewed.rating}</Text>
                    </View>
                  )}
                  {p && (
                    <Btn label="View" variant="b" size="sm" block onPress={() => router.push({ pathname: '/provider/[id]', params: { id: p.id } })} />
                  )}
                </View>
              </Card>
            );
          })
        ) : (
          <Empty
            icon="calendar-outline"
            title="Nothing here yet"
            text={
              tab === 'upcoming'
                ? 'Your upcoming appointments will appear here. Find your next glow-up!'
                : tab === 'completed'
                ? 'Completed appointments will appear here.'
                : 'Cancelled or declined bookings will appear here.'
            }
            action={tab === 'upcoming' ? 'Browse services' : undefined}
            onAction={() => router.push('/discover')}
          />
        )}
      </ScrollView>

      {payTarget ? (
        <View style={{ ...StyleSheet_overlay, justifyContent: 'flex-end', alignItems: 'center' }}>
          <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setPayTarget(null)} />
          <View style={{ width: '100%', maxWidth: 560, backgroundColor: C.bg, borderTopWidth: 1, borderColor: C.line, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, padding: 18, paddingBottom: 30 }}>
            <Text style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600', marginBottom: 4 }}>Choose a payment method</Text>
            <Text style={{ color: C.ink3, fontSize: 12.5, marginBottom: 14 }}>
              {fmtRM(app.db.bookings.find((b) => b.id === payTarget)?.price || 0)} · {hitpayConfigured() ? 'secure HitPay checkout' : 'mock checkout — no real charge'}
            </Text>
            <View style={{ gap: 8 }}>
              {methodsForCheckout(hitpayConfigured()).map((m) => (
                <Pressable
                  key={m.key}
                  onPress={async () => {
                    const target = payTarget;
                    setPayTarget(null);
                    const booking = app.db.bookings.find((b) => b.id === target);
                    if (!booking) return;
                    const r = await startCheckout(booking, m.key);
                    if (r.ok) {
                      app.showToast(r.pending
                        ? 'Opening the HitPay checkout — the payment is confirmed automatically when it completes.'
                        : 'Payment recorded (mock)');
                    } else {
                      app.showToast(r.error || 'Could not start the payment. Try again.');
                    }
                    app.bump();
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: C.line2, backgroundColor: C.white, borderRadius: R.md, padding: 13 }}
                >
                  <View style={{ width: 58, height: 20, alignItems: 'center', justifyContent: 'center' }}>
                    <PayLogos method={m.key} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, color: C.ink, fontWeight: '600' }}>{m.label}</Text>
                    <Text style={{ fontSize: 11.5, color: C.ink3 }}>{m.sub}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={C.ink3} />
                </Pressable>
              ))}
            </View>
            <Btn label="Cancel" variant="o" size="sm" block style={{ marginTop: 12 }} onPress={() => setPayTarget(null)} />
          </View>
        </View>
      ) : null}
      {refundTarget ? (
        <View style={{ ...StyleSheet_overlay, justifyContent: 'flex-end', alignItems: 'center' }}>
          <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => closeRefund()} />
          <View style={{ width: '100%', maxWidth: 560, backgroundColor: C.bg, borderTopWidth: 1, borderColor: C.line, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, padding: 18, paddingBottom: 30 }}>
            <Text style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600', marginBottom: 10 }}>Refund this payment?</Text>
            <Text style={{ color: C.ink2, fontSize: 13.5, marginBottom: 12 }}>
              {fmtRM(app.db.bookings.find((b) => b.id === refundTarget)?.price || 0)} · mock checkout, nothing real is refunded. The pending payout to the studio is cancelled.
            </Text>
            <Text style={{ fontSize: 12.5, color: C.ink2, fontWeight: '600', marginBottom: 8 }}>Why are you asking for a refund?</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 10 }}>
              {REFUND_REASONS.map((r) => (
                <Chip key={r} on={refundReason === r} onPress={() => setRefundReason(r)}>{r}</Chip>
              ))}
            </View>
            {refundReason === 'Other' ? (
              <TextInput
                value={refundOther}
                onChangeText={setRefundOther}
                placeholder="Type your reason…"
                placeholderTextColor={C.ink3}
                multiline
                maxLength={300}
                style={{ borderWidth: 1, borderColor: C.line2, backgroundColor: C.white, borderRadius: R.md, padding: 10, fontSize: 13.5, color: C.ink, minHeight: 64, textAlignVertical: 'top', marginBottom: 10 }}
              />
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn label="Keep payment" variant="o" size="sm" block onPress={() => closeRefund()} />
              <Btn
                label="Refund it"
                variant="d"
                size="sm"
                block
                disabled={!refundReason || (refundReason === 'Other' && !refundOther.trim())}
                onPress={() => {
                  setPaymentStatus(refundTarget, 'refunded', undefined, refundReason === 'Other' ? refundOther.trim() : refundReason || undefined);
                  app.showToast('Refund recorded (mock) — the studio has been notified.');
                  app.bump();
                  closeRefund();
                }}
              />
            </View>
          </View>
        </View>
      ) : null}
      {confirmCancel ? (
        <View style={{ ...StyleSheet_overlay, justifyContent: 'flex-end', alignItems: 'center' }}>
          <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => closeCancel()} />
          <View style={{ width: '100%', maxWidth: 560, backgroundColor: C.bg, borderTopWidth: 1, borderColor: C.line, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, padding: 18, paddingBottom: 30 }}>
            <Text style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600', marginBottom: 10 }}>Cancel booking?</Text>
            <Text style={{ color: C.ink2, fontSize: 13.5, marginBottom: 12 }}>The provider will be notified and the time slot released. This cannot be undone.</Text>
            <Text style={{ fontSize: 12.5, color: C.ink2, fontWeight: '600', marginBottom: 8 }}>Why are you cancelling?</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 10 }}>
              {CANCEL_REASONS.map((r) => (
                <Chip key={r} on={cancelReason === r} onPress={() => setCancelReason(r)}>{r}</Chip>
              ))}
            </View>
            {cancelReason === 'Other' ? (
              <TextInput
                value={otherReason}
                onChangeText={setOtherReason}
                placeholder="Type your reason…"
                placeholderTextColor={C.ink3}
                multiline
                maxLength={300}
                style={{ borderWidth: 1, borderColor: C.line2, backgroundColor: C.white, borderRadius: R.md, padding: 10, fontSize: 13.5, color: C.ink, minHeight: 64, textAlignVertical: 'top', marginBottom: 10 }}
              />
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn label="Keep booking" variant="o" size="sm" block onPress={() => closeCancel()} />
              <Btn
                label="Cancel it"
                variant="d"
                size="sm"
                block
                disabled={!cancelReason || (cancelReason === 'Other' && !otherReason.trim())}
                onPress={() => {
                  setBookingStatus(confirmCancel, true, 'cancel', cancelReason === 'Other' ? otherReason.trim() : cancelReason || undefined);
                  app.showToast('Booking cancelled — the slot has been released.');
                  app.bump();
                  closeCancel();
                }}
              />
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
function Meta({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Ionicons name={icon} size={13} color={C.brand700} />
      <Text style={{ fontSize: 12, color: C.ink2 }}>{text}</Text>
    </View>
  );
}
const StyleSheet_overlay: import('react-native').ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 100, backgroundColor: 'rgba(28,24,21,0.45)' };
