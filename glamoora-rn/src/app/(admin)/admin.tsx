import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { TopBar } from '../../components/topbar';
import { Avatar, Btn, Card, Chip, LRow, Pill, StatBox, SwitchRow } from '../../components/ui';
import { profileOf, setBookingStatusAdmin, setCategoryActive, setVerification, serviceOf, userById, refundRequests, payoutBatches, payoutAccountOf, confirmPayoutBatch, runWeeklyPayoutBatch, handleRefundRequest } from '../../db/core';
import { buildPayoutCsv } from '../../domain/payoutCsv';
import { useApp } from '../../store';
import { C, R, SERIF } from '../../theme';
import { fmtDate, fmtRM } from '../../utils';
import { MetricsPanel } from '../../components/metrics';
import { CredentialQueue, ReportsPanel, VerificationQueue } from '../../components/reports';
import type { BookingStatus, PayoutBatch } from '../../types';

const PAYOUT_MARKS_KEY = 'glamoora.payout-marks.v1';
type PayoutMarks = Record<string, string[]>;

function parsePayoutMarks(raw: string | null): PayoutMarks {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: PayoutMarks = {};
    for (const [batchId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(value)) out[batchId] = value.filter((id): id is string => typeof id === 'string');
    }
    return out;
  } catch {
    return {};
  }
}

type TransferRow = {
  providerId: string;
  name: string;
  bank: string;
  account: string;
  holder: string;
  net: number;
  count: number;
  refs: string[];
  missing: boolean;
};

type Tab = 'overview' | 'providers' | 'reports' | 'categories' | 'bookings' | 'users' | 'metrics' | 'money';

export default function AdminScreen() {
  const app = useApp();
  const [tab, setTab] = useState<Tab>('overview');
  const d = app.db;
  const customers = d.users.filter((u) => u.role === 'customer').length;
  const providers = d.users.filter((u) => u.role === 'provider').length;
  const doneN = d.bookings.filter((b) => b.status === 'completed').length;
  const cancelledN = d.bookings.filter((b) => ['cancelled', 'rejected'].includes(b.status)).length;
  const completion = d.bookings.length ? Math.round((doneN / d.bookings.length) * 100) : 0;
  const abv = d.bookings.length ? Math.round(d.bookings.reduce((a, b) => a + b.price, 0) / d.bookings.length) : 0;
  const revN = d.bookings.filter((b) => b.status === 'completed').reduce((a, b) => a + b.price, 0);
  const top = [...d.profiles].sort((a, b) => b.avg - a.avg).slice(0, 5);

  const openReports = d.reports.filter((r) => r.status === 'open').length;
  const pendingProviders = new Set(d.profiles.filter((p) => p.verification === 'pending').map((p) => p.id));
  d.credentials.forEach((c) => {
    if (c.reviewStatus !== 'pending') return;
    const a = d.applications.find((x) => x.id === c.applicationId);
    if (a && a.status !== 'draft') pendingProviders.add(a.providerId);
  });
  const pendingVerif = pendingProviders.size;
  const openRefunds = refundRequests().filter((r) => r.status === 'requested').length;
  const TABS: { k: Tab; label: string; badge?: number }[] = [
    { k: 'overview', label: 'Overview' },
    { k: 'providers', label: 'Providers', badge: pendingVerif },
    { k: 'reports', label: 'Reports', badge: openReports },
    { k: 'categories', label: 'Categories' },
    { k: 'bookings', label: 'Bookings' },
    { k: 'users', label: 'Users' },
    { k: 'money', label: 'Money', badge: openRefunds },
    { k: 'metrics', label: 'Metrics' },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar title="Admin console" sub="Marketplace controls" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 90 , width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
          {TABS.map((t) => (
            <Pressable key={t.k} onPress={() => setTab(t.k)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, borderWidth: 1, backgroundColor: tab === t.k ? C.ink : C.white, borderColor: tab === t.k ? C.ink : C.line2 }}>
              <Text style={{ color: tab === t.k ? C.white : C.ink2, fontWeight: '600', fontSize: 12.5 }}>{t.label}</Text>
              {!!t.badge && (
                <View style={{ minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, backgroundColor: tab === t.k ? C.white : C.brand, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: tab === t.k ? C.ink : C.white }}>{t.badge}</Text>
                </View>
              )}
            </Pressable>
          ))}
        </View>

        {tab === 'overview' ? (
          <View>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
              <StatBox value={String(customers)} label="Customers" />
              <StatBox value={String(providers)} label="Providers" />
              <StatBox value={String(d.bookings.length)} label="Bookings" />
              <StatBox value={completion + '%'} label="Completed" />
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              <StatBox value={fmtRM(abv)} label="Avg booking" small />
              <StatBox value={fmtRM(revN)} label="GMV (done)" small />
              <StatBox value={String(cancelledN)} label="Cancelled" />
              <StatBox value={String(d.reviews.length)} label="Reviews" />
            </View>
            <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', marginBottom: 10 }}>Top rated providers</Text>
            <Card flush>
              {top.map((p) => (
                <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.line }}>
                  <Avatar name={p.displayName} size={38} uri={p.photo || undefined} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, color: C.ink, fontWeight: '700' }}>{p.displayName}</Text>
                    <Text style={{ fontSize: 11, color: C.ink3 }} numberOfLines={1}>
                      {p.categoryIds.map((id) => d.categories.find((c) => c.id === id)?.name).filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row' }}>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Ionicons key={i} name={i <= Math.round(p.avg) ? 'star' : 'star-outline'} size={11} color={C.gold} />
                    ))}
                  </View>
                  <Text style={{ color: C.ink, fontWeight: '700', fontSize: 13 }}>{p.avg.toFixed(1)}</Text>
                </View>
              ))}
            </Card>
            <Card style={{ marginTop: 12, backgroundColor: C.brand50, borderColor: C.brand100 }}>
              <Text style={{ fontSize: 11.5, color: C.ink3 }}>
                Funnel (demo data): {d.bookings.length} bookings → {d.bookings.filter((b) => b.status !== 'pending').length} decided → {doneN} completed.
              </Text>
            </Card>
          </View>
        ) : null}

        {tab === 'providers' ? (
          <View>
            <VerificationQueue />
            <CredentialQueue />
            <Card flush>
              {d.profiles.map((p) => (
                <View key={p.id} style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: C.line, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '700' }} numberOfLines={1}>{p.displayName}</Text>
                    <Text style={{ fontSize: 11.5, color: C.ink3 }} numberOfLines={1}>{p.addr} · ★ {p.avg.toFixed(1)} ({p.reviewCount})</Text>
                    <View style={{ marginTop: 5 }}>
                      <Pill status={p.verification} label={p.verification === 'pending' ? 'Pending verification' : undefined} />
                    </View>
                  </View>
                  {p.verification !== 'verified' ? (
                    <Btn label="Verify" variant="p" size="xs" onPress={() => { setVerification(p.id, 'verified'); app.bump(); app.showToast(p.displayName + ' verified ✓'); }} />
                  ) : null}
                  {p.verification !== 'suspended' ? (
                    <Btn label="Suspend" variant="d" size="xs" onPress={() => { setVerification(p.id, 'suspended'); app.bump(); app.showToast(p.displayName + ' suspended'); }} />
                  ) : (
                    <Btn label="Reactivate" variant="o" size="xs" onPress={() => { setVerification(p.id, 'unverified'); app.bump(); app.showToast(p.displayName + ' reactivated'); }} />
                  )}
                </View>
              ))}
            </Card>
            <Card style={{ marginTop: 12, backgroundColor: C.brand50, borderColor: C.brand100 }}>
              <Text style={{ fontSize: 11.5, color: C.ink3 }}>
                Verified badge is granted manually here. Suspended providers hide from customer booking but stay visible with a warning.
              </Text>
            </Card>
          </View>
        ) : null}

        {tab === 'reports' ? <ReportsPanel /> : null}

        {tab === 'money' ? <MoneyPanel /> : null}

        {tab === 'metrics' ? <MetricsPanel /> : null}

        {tab === 'categories' ? (
          <Card flush>
            {d.categories.map((c) => (
              <View key={c.id}>
                <SwitchRow
                  title={c.name}
                  sub={c.desc + ' · ' + d.profiles.filter((p) => p.categoryIds.includes(c.id)).length + ' pros'}
                  value={c.active}
                  onValueChange={(v) => { setCategoryActive(c.id, v); app.bump(); }}
                />
              </View>
            ))}
          </Card>
        ) : null}

        {tab === 'bookings' ? (
          <Card flush>
            {[...d.bookings].sort((a, b) => b.createdAt - a.createdAt).map((b) => {
              const s = serviceOf(b.serviceId);
              const p = profileOf(b.providerId);
              const cu = userById(b.customerId);
              return (
                <View key={b.id} style={{ padding: 11, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.line }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 13, color: C.ink, fontWeight: '700', flex: 1 }} numberOfLines={1}>{s?.name}</Text>
                    <Pill status={b.status} />
                  </View>
                  <Text style={{ fontSize: 11.5, color: C.ink3, marginVertical: 4 }}>
                    {b.ref} · {cu?.name} → {p?.displayName} · {fmtDate(b.date)} {b.start || ''} · {fmtRM(b.price)}
                  </Text>
                  <StatusPicker b={b} />
                </View>
              );
            })}
          </Card>
        ) : null}

        {tab === 'users' ? (
          <Card flush>
            {d.users.map((u) => (
              <View key={u.id}>
                <LRow
                  icon={u.role === 'provider' ? 'brush-outline' : u.role === 'admin' ? 'shield-checkmark-outline' : 'person-outline'}
                  title={u.name}
                  sub={[u.email, u.phone].filter(Boolean).join(' · ')}
                  right={<Chip mono>{u.role}</Chip>}
                />
              </View>
            ))}
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}

function MoneyPanel() {
  const app = useApp();
  const d = app.db;
  const reqs = refundRequests();
  const batches = payoutBatchesSafe();
  const [busy, setBusy] = useState(false);
  const [marks, setMarks] = useState<PayoutMarks>({});
  const [marksReady, setMarksReady] = useState(false);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(PAYOUT_MARKS_KEY)
      .then((raw) => {
        if (!active) return;
        setMarks(parsePayoutMarks(raw));
        setMarksReady(true);
      })
      .catch(() => {
        if (active) setMarksReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!marksReady) return;
    AsyncStorage.setItem(PAYOUT_MARKS_KEY, JSON.stringify(marks)).catch(() => {});
  }, [marks, marksReady]);

  const transferRows = (batchId: string): TransferRow[] => {
    const rows = new Map<string, TransferRow>();
    for (const po of d.payouts) {
      if (po.batchId !== batchId || po.status === 'cancelled') continue;
      const pr = profileOf(po.providerId);
      const acct = payoutAccountOf(po.providerId);
      const booking = d.bookings.find((b) => b.id === po.bookingId);
      const prev = rows.get(po.providerId);
      rows.set(po.providerId, {
        providerId: po.providerId,
        name: pr?.displayName || po.providerId,
        bank: acct?.bankName || 'Missing bank details',
        account: acct?.accountNumber || '—',
        holder: acct?.accountHolderName || '—',
        net: (prev?.net || 0) + po.net,
        count: (prev?.count || 0) + 1,
        refs: [...(prev?.refs || []), booking?.ref || po.bookingId.slice(0, 8)],
        missing: !acct || (prev?.missing ?? false),
      });
    }
    return [...rows.values()];
  };
  const togglePaid = (batchId: string, providerId: string) => {
    setMarks((prev) => {
      const current = prev[batchId] || [];
      return {
        ...prev,
        [batchId]: current.includes(providerId)
          ? current.filter((id) => id !== providerId)
          : [...current, providerId],
      };
    });
  };
  const clearRunMarks = (batchId: string) => {
    setMarks((prev) => {
      if (!prev[batchId]) return prev;
      const next = { ...prev };
      delete next[batchId];
      return next;
    });
  };
  const copyAccount = async (tr: TransferRow) => {
    if (tr.missing) return;
    try {
      const ok = await Clipboard.setStringAsync(tr.account);
      app.showToast(ok === false ? 'Could not copy account number' : `Copied ${tr.name}'s account number`);
    } catch {
      app.showToast('Could not copy account number');
    }
  };
  const exportRun = async (bt: PayoutBatch) => {
    const rows = transferRows(bt.id);
    if (!rows.length) {
      app.showToast('No payouts to export in this run');
      return;
    }
    if (rows.some((r) => r.missing)) {
      app.showToast('Some payouts in this run are missing bank details.');
      return;
    }
    const csv = buildPayoutCsv(
      rows.map((r) => ({
        providerName: r.name,
        bankName: r.bank,
        accountNumber: r.account,
        accountHolderName: r.holder,
        net: r.net,
        count: r.count,
        references: r.refs,
      })),
      bt.label
    );
    const filename = `glamoora-payout-run-${bt.id.slice(0, 8)}.csv`;
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      app.showToast(`Exported ${rows.length} payout row${rows.length === 1 ? '' : 's'} to CSV`);
      return;
    }
    try {
      const result = await Share.share({ title: filename, message: csv });
      if (result.action !== Share.dismissedAction) app.showToast('Payout CSV ready to save or share');
    } catch {
      app.showToast('Could not open the share sheet.');
    }
  };
  return (
    <View>
      {/* Refund requests */}
      <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', marginBottom: 8 }}>Refund requests</Text>
      {reqs.length ? (
        <Card flush style={{ marginBottom: 14 }}>
          {reqs.map((r) => {
            const b = d.bookings.find((x) => x.id === r.bookingId);
            const cu = userById(r.customerId);
            const p = profileOf(r.providerId);
            return (
              <View key={r.id} style={{ padding: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ fontSize: 13, color: C.ink, fontWeight: '700', flex: 1 }} numberOfLines={1}>{b?.ref} · {fmtRM(r.amount)}</Text>
                  <Chip mono>{r.status}</Chip>
                </View>
                <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 3 }} numberOfLines={2}>
                  {cu?.name} → {p?.displayName} · {r.reason}
                </Text>
                {r.note ? <Text style={{ fontSize: 11, color: C.ink3, marginTop: 2 }}>Note: {r.note}</Text> : null}
                {r.status === 'requested' ? (
                  <View style={{ flexDirection: 'row', gap: 7, marginTop: 8 }}>
                    <Btn
                      label="Refuse"
                      variant="o"
                      size="xs"
                      block
                      disabled={busy}
                      onPress={async () => {
                        setBusy(true);
                        const res = await handleRefundRequest(r.id, false, 'Reviewed and refused by admin');
                        setBusy(false);
                        app.showToast(res.err ? res.err : 'Refund refused');
                        app.bump();
                      }}
                    />
                    <Btn
                      label="Approve & refund"
                      variant="p"
                      size="xs"
                      block
                      disabled={busy}
                      onPress={async () => {
                        setBusy(true);
                        const res = await handleRefundRequest(r.id, true);
                        setBusy(false);
                        app.showToast(res.err ? res.err : 'Refund approved — the customer is notified');
                        app.bump();
                      }}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : (
        <Card style={{ marginBottom: 14 }}>
          <Text style={{ fontSize: 12, color: C.ink3 }}>No refund requests. Customers ask for refunds from My bookings.</Text>
        </Card>
      )}

      {/* Weekly payout runs */}
      <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', marginBottom: 8 }}>Weekly payout runs</Text>
      <Text style={{ fontSize: 11.5, color: C.ink3, marginBottom: 8, lineHeight: 17 }}>
        Every Friday 8:00 pm (MYT) pending earnings cleared before the Friday 12:00 pm (MYT) cut-off sweep into one run — 10% platform fee already deducted. Later earnings roll into next Friday&apos;s run. Copy each account number into Maybank2u/MAE, pay the net amount, then mark the provider as paid. Transferred marks are saved on this device only. Export the CSV any time for your records. Bank details are visible to admins only.
      </Text>
      {batches.length ? (
        <Card flush style={{ marginBottom: 14 }}>
          {batches.map((bt) => {
            const rows = transferRows(bt.id);
            const runMarks = new Set(marks[bt.id] || []);
            const isPaid = bt.status === 'paid';
            const paidCount = rows.filter((tr) => isPaid || runMarks.has(tr.providerId)).length;
            const allPaid = rows.length > 0 && rows.every((tr) => !tr.missing && (isPaid || runMarks.has(tr.providerId)));
            return (
              <View key={bt.id} style={{ padding: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                  <Text style={{ fontSize: 13, color: C.ink, fontWeight: '700', flex: 1 }}>{bt.label}</Text>
                  <Chip mono>{bt.status}</Chip>
                </View>
                <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 3 }}>
                  {bt.count} payout{bt.count === 1 ? '' : 's'} · gross {fmtRM(bt.totalGross)} · fee {fmtRM(bt.totalFee)} · net {fmtRM(bt.totalNet)}
                </Text>
                <Text style={{ fontSize: 11.5, color: isPaid || allPaid ? C.green : C.ink3, marginTop: 4, fontWeight: '600' }}>
                  {isPaid
                    ? `${rows.length} provider${rows.length === 1 ? '' : 's'} paid`
                    : `${paidCount} of ${rows.length} provider${rows.length === 1 ? '' : 's'} marked transferred`}
                </Text>
                <View style={{ marginTop: 9, gap: 6 }}>
                  {rows.map((tr) => {
                    const marked = isPaid || runMarks.has(tr.providerId);
                    return (
                      <View key={tr.providerId} style={{ backgroundColor: marked ? C.greenBg : C.bg, borderWidth: 1, borderColor: marked ? C.green : C.line, borderRadius: R.sm, padding: 9 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                          <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '700', color: C.ink }}>{tr.name}</Text>
                          <Text style={{ fontSize: 12.5, fontWeight: '700', color: C.ink }}>{fmtRM(tr.net)}</Text>
                        </View>
                        <Text style={{ fontSize: 12, color: C.ink2, marginTop: 3 }}>{tr.bank} · {tr.account}</Text>
                        <Text style={{ fontSize: 11, color: C.ink3, marginTop: 1 }}>Holder: {tr.holder} · {tr.count} payout{tr.count === 1 ? '' : 's'}</Text>
                        <Text style={{ fontSize: 11, color: C.ink3, marginTop: 2 }}>Refs: {tr.refs.join(', ')}</Text>
                        {tr.missing ? (
                          <Text style={{ fontSize: 11.5, color: C.red, marginTop: 4, fontWeight: '600' }}>
                            Missing bank details — provider must add them before payout.
                          </Text>
                        ) : null}
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                          <Pressable
                            onPress={() => void copyAccount(tr)}
                            disabled={tr.missing}
                            accessibilityRole="button"
                            accessibilityLabel={`Copy ${tr.name}'s account number`}
                            style={({ pressed }) => [{
                              flex: 1,
                              minHeight: 44,
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 6,
                              borderRadius: R.pill,
                              borderWidth: 1,
                              borderColor: C.line2,
                              backgroundColor: C.white,
                              opacity: tr.missing ? 0.45 : pressed ? 0.85 : 1,
                            }]}
                          >
                            <Ionicons name="copy-outline" size={15} color={C.ink} />
                            <Text style={{ fontSize: 12.5, fontWeight: '600', color: C.ink }}>Copy account</Text>
                          </Pressable>
                          {!isPaid ? (
                            <Pressable
                              onPress={() => togglePaid(bt.id, tr.providerId)}
                              disabled={tr.missing}
                              accessibilityRole="checkbox"
                              accessibilityState={{ checked: marked, disabled: tr.missing }}
                              accessibilityLabel={`${tr.name} transferred`}
                              style={({ pressed }) => [{
                                flex: 1,
                                minHeight: 44,
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 6,
                                borderRadius: R.pill,
                                borderWidth: 1,
                                borderColor: marked ? C.green : C.line2,
                                backgroundColor: marked ? C.greenBg : C.white,
                                opacity: tr.missing ? 0.45 : pressed ? 0.85 : 1,
                              }]}
                            >
                              <Ionicons name={marked ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={marked ? C.green : C.ink2} />
                              <Text style={{ fontSize: 12.5, fontWeight: '600', color: marked ? C.green : C.ink2 }}>{marked ? 'Paid' : 'Mark paid'}</Text>
                            </Pressable>
                          ) : (
                            <View style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: R.pill, borderWidth: 1, borderColor: C.green, backgroundColor: C.greenBg }}>
                              <Ionicons name="checkmark-circle" size={16} color={C.green} />
                              <Text style={{ fontSize: 12.5, fontWeight: '600', color: C.green }}>Paid</Text>
                            </View>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </View>
                <View style={{ marginTop: 8, gap: 7 }}>
                  {bt.status === 'open' ? (
                    <>
                      <Btn
                        label="Confirm transfers done — mark paid"
                        variant="p"
                        size="sm"
                        block
                        style={{ minHeight: 44 }}
                        disabled={busy || !allPaid}
                        onPress={async () => {
                          setBusy(true);
                          const res = await confirmPayoutBatch(bt.id);
                          setBusy(false);
                          if (!res.err) clearRunMarks(bt.id);
                          app.showToast(res.err ? res.err : 'Payout run confirmed — providers notified');
                          app.bump();
                        }}
                      />
                      {!allPaid ? (
                        <Text style={{ fontSize: 11.5, color: C.ink3, lineHeight: 16 }}>
                          {rows.some((tr) => tr.missing)
                            ? 'Fix missing bank details before confirming this run.'
                            : `Mark every provider as paid to enable confirmation (${paidCount}/${rows.length}).`}
                        </Text>
                      ) : (
                        <Text style={{ fontSize: 11.5, color: C.green, fontWeight: '600', lineHeight: 16 }}>
                          All providers marked paid. Confirming notifies them.
                        </Text>
                      )}
                    </>
                  ) : null}
                  <Btn
                    label="Export payout run (CSV)"
                    icon="download-outline"
                    variant="o"
                    size="sm"
                    block
                    style={{ minHeight: 44 }}
                    disabled={busy}
                    onPress={() => void exportRun(bt)}
                  />
                </View>
              </View>
            );
          })}
        </Card>
      ) : (
        <Card style={{ marginBottom: 14 }}>
          <Text style={{ fontSize: 12, color: C.ink3 }}>No payout runs yet. Eligible earnings sweep every Friday 8:00 pm (MYT) after the 12:00 pm cut-off.</Text>
        </Card>
      )}
      <Btn
        label="Run weekly sweep now"
        variant="o"
        size="sm"
        block
        disabled={busy}
        onPress={async () => {
          setBusy(true);
          const res = await runWeeklyPayoutBatch();
          setBusy(false);
          app.showToast(res.err ? res.err : res.value ? `Swept ${res.value.count} payouts — ${res.value.label}` : 'Nothing to sweep');
          app.bump();
        }}
      />
    </View>
  );
}

function payoutBatchesSafe() {
  try {
    return payoutBatches();
  } catch {
    return [];
  }
}

function StatusPicker({ b }: { b: { id: string; status: BookingStatus } }) {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const opts: BookingStatus[] = ['pending', 'confirmed', 'rejected', 'cancelled', 'completed', 'no_show'];
  return (
    <View style={{ position: 'relative', zIndex: 40, elevation: 40 }}>
      <Pressable onPress={() => setOpen((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderWidth: 1, borderColor: C.line2, borderRadius: R.sm, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: C.white }}>
        <Text style={{ fontSize: 12, color: C.ink2, fontWeight: '600' }}>{b.status}</Text>
        <Ionicons name="chevron-down" size={13} color={C.ink3} />
      </Pressable>
      {open ? (
        <View style={{ position: 'absolute', top: 38, left: 0, width: 150, backgroundColor: C.white, borderRadius: R.md, borderWidth: 1, borderColor: C.line, zIndex: 40, elevation: 40, boxShadow: '0 10px 24px -12px rgba(28,24,21,0.28)' }}>
          {opts.map((o) => (
            <Pressable
              key={o}
              onPress={() => {
                const ok = setBookingStatusAdmin(b.id, o);
                if (!ok) app.showToast('That status transition is not allowed');
                else { app.bump(); app.showToast('Booking set to ' + o); }
                setOpen(false);
              }}
              style={{ paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.line }}
            >
              <Text style={{ fontSize: 12.5, color: o === b.status ? C.brand700 : C.ink }}>{o}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
