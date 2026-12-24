import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { TopBar } from '../../components/topbar';
import { Avatar, Btn, Card, Chip, Empty, Pill, Row, Seg } from '../../components/ui';
import { PayLogos } from '../../components/paylogo';
import { profileOf, serviceOf, setBookingStatus, requestRefund, refundRequestOf } from '../../db/core';
import { lateCancellationFee, LATE_CANCEL_FEE } from '../../domain/metrics';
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
  const [cancelOpenedAt, setCancelOpenedAt] = useState(0);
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
            const rr = refundRequestOf(b.id);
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
                {b.locType === 'customer' && b.status === 'confirmed' ? (
                  <Btn
                    label="Track specialist"
                    variant="p"
                    size="sm"
                    block
                    icon="navigate-outline"
                    style={{ marginTop: 9 }}
                    onPress={() => router.push({ pathname: '/track/[id]', params: { id: b.id } })}
                  />
                ) : null}
                {['pending', 'confirmed'].includes(b.status) ? (
                  <Text style={{ fontSize: 11, color: C.ink3, marginTop: 3 }}>
                    Free cancellation until 1 hour before your appointment — inside that, a RM{LATE_CANCEL_FEE.toFixed(0)} fee applies (instant bookings exempt).
                  </Text>
                ) : null}
                {rr && rr.status === 'requested' ? (
                  <Text style={{ fontSize: 11, color: C.amber, marginTop: 3 }}>Refund requested — under review.</Text>
                ) : null}
                {rr && rr.status === 'refused' ? (
                  <Text style={{ fontSize: 11, color: C.ink3, marginTop: 3 }}>Refund refused{rr.note ? `: ${rr.note}` : '.'}</Text>
                ) : null}
                {rr && rr.status === 'settled' ? (
                  <Text style={{ fontSize: 11, color: C.green, marginTop: 3 }}>Refund approved — RM{rr.amount.toFixed(2)} on its way back.</Text>
                ) : null}
                <View style={{ flexDirection: 'row', gap: 7, marginTop: 8 }}>
                  {b.paymentStatus === 'unpaid' && ['pending', 'confirmed', 'completed'].includes(b.status) && (
                    <Btn label={hitpayConfigured() ? 'Pay now' : 'Pay now (mock)'} variant="p" size="sm" block onPress={() => setPayTarget(b.id)} />
                  )}
                  {b.paymentStatus === 'mock_paid' && rr?.status !== 'requested' && (
                    <Btn label="Request refund" variant="d" size="sm" block onPress={() => { setRefundTarget(b.id); setRefundReason(null); setRefundOther(''); }} />
                  )}
                  {['pending', 'confirmed'].includes(b.status) && (
                    <Btn label="Cancel" variant="d" size="sm" block onPress={() => { setCancelOpenedAt(Date.now()); setConfirmCancel(b.id); }} />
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
            <Text style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600', marginBottom: 10 }}>Request a refund?</Text>
            <Text style={{ color: C.ink2, fontSize: 13.5, marginBottom: 12 }}>
              {fmtRM(app.db.bookings.find((b) => b.id === refundTarget)?.price || 0)} — a Glamoora admin reviews your request and returns the money to your payment method. The studio is notified.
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
                label="Send request"
                variant="d"
                size="sm"
                block
                disabled={!refundReason || (refundReason === 'Other' && !refundOther.trim())}
                onPress={async () => {
                  const target = refundTarget;
                  closeRefund();
                  if (!target) return;
                  const r = await requestRefund(target, refundReason === 'Other' ? refundOther.trim() : refundReason || '');
                  app.showToast(r.err ? r.err : 'Refund request sent — an admin will review it shortly.');
                  app.bump();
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
            {(() => {
              const target = app.db.bookings.find((b) => b.id === confirmCancel);
              if (!target || target.status !== 'confirmed') return null;
              const fee = lateCancellationFee(cancelOpenedAt, target);
              return fee > 0 ? (
                <Text style={{ color: C.red, fontSize: 13, fontWeight: '700', marginBottom: 10 }}>
                  Late cancellation — a RM{LATE_CANCEL_FEE.toFixed(0)} fee applies{target.paymentStatus === 'mock_paid' ? '; your refund is the price minus the fee.' : '.'}
                </Text>
              ) : (
                <Text style={{ color: C.green, fontSize: 13, fontWeight: '600', marginBottom: 10 }}>
                  More than an hour before your appointment — cancellation is free.
                </Text>
              );
            })()}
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
