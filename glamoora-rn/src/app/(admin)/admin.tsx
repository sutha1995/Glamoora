import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { TopBar } from '../../components/topbar';
import { Avatar, Btn, Card, Chip, LRow, Pill, StatBox, SwitchRow } from '../../components/ui';
import { profileOf, setBookingStatusAdmin, setCategoryActive, setVerification, serviceOf, userById, refundRequests, payoutBatches, payoutAccountOf, confirmPayoutBatch, runWeeklyPayoutBatch, handleRefundRequest } from '../../db/core';
import { buildPayoutCsv } from '../../domain/payoutCsv';
import { useApp } from '../../store';
import { C, R, SERIF } from '../../theme';
import { fmtDate, fmtRM } from '../../utils';
import { MetricsPanel } from '../../components/metrics';
import { ReportsPanel, VerificationQueue } from '../../components/reports';
import type { BookingStatus, PayoutBatch } from '../../types';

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
  const pendingVerif = d.profiles.filter((p) => p.verification === 'pending').length;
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
                  sub={u.email + ' · ' + (u.phone || '')}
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
  const openReqs = reqs.filter((r) => r.status === 'requested');
  const transferRows = (batchId: string) => {
    const rows = new Map<string, { name: string; bank: string; account: string; holder: string; net: number; count: number; refs: string[]; missing: boolean }>();
    for (const po of d.payouts) {
      if (po.batchId !== batchId || po.status === 'cancelled') continue;
      const pr = profileOf(po.providerId);
      const acct = payoutAccountOf(po.providerId);
      const booking = d.bookings.find((b) => b.id === po.bookingId);
      const prev = rows.get(po.providerId);
      rows.set(po.providerId, {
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
      <Text style={{ fontSize: 11.5, color: C.ink3, marginBottom: 8 }}>
        Every Friday 8:00 pm (MYT) pending earnings sweep into one run — 10% platform fee already deducted. Export the CSV for your bank&apos;s bulk transfer, then confirm the run. Bank details are visible to admins only.
      </Text>
      {batches.length ? (
        <Card flush style={{ marginBottom: 14 }}>
          {batches.map((bt) => (
            <View key={bt.id} style={{ padding: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.line }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 13, color: C.ink, fontWeight: '700', flex: 1 }} numberOfLines={1}>{bt.label}</Text>
                <Chip mono>{bt.status}</Chip>
              </View>
              <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 3 }}>
                {bt.count} payout{bt.count === 1 ? '' : 's'} · gross {fmtRM(bt.totalGross)} · fee {fmtRM(bt.totalFee)} · net {fmtRM(bt.totalNet)}
              </Text>
              <View style={{ marginTop: 9, gap: 6 }}>
                {transferRows(bt.id).map((tr, i) => (
                  <View key={i} style={{ backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: R.sm, padding: 9 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '700', color: C.ink }} numberOfLines={1}>{tr.name}</Text>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: C.ink }}>{fmtRM(tr.net)}</Text>
                    </View>
                    <Text style={{ fontSize: 12, color: C.ink2, marginTop: 3 }}>{tr.bank} · {tr.account}</Text>
                    <Text style={{ fontSize: 11, color: C.ink3, marginTop: 1 }}>Holder: {tr.holder} · {tr.count} payout{tr.count === 1 ? '' : 's'}</Text>
                  </View>
                ))}
              </View>
              <View style={{ marginTop: 8, gap: 7 }}>
                {bt.status === 'open' ? (
                  <Btn
                    label="Confirm transfers done — mark paid"
                    variant="p"
                    size="sm"
                    block
                    disabled={busy}
                    onPress={async () => {
                      setBusy(true);
                      const res = await confirmPayoutBatch(bt.id);
                      setBusy(false);
                      app.showToast(res.err ? res.err : 'Payout run confirmed — providers notified');
                      app.bump();
                    }}
                  />
                ) : null}
                <Btn
                  label="Export payout run (CSV)"
                  icon="download-outline"
                  variant="o"
                  size="sm"
                  block
                  disabled={busy}
                  onPress={() => void exportRun(bt)}
                />
              </View>
            </View>
          ))}
        </Card>
      ) : (
        <Card style={{ marginBottom: 14 }}>
          <Text style={{ fontSize: 12, color: C.ink3 }}>No payout runs yet. The next Friday 8:00 pm sweep creates one.</Text>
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
