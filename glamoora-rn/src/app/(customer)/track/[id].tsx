import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { MapCanvas } from '../../../components/mapview';
import { TopBar } from '../../../components/topbar';
import { Avatar, Card, Empty, Pill } from '../../../components/ui';
import { repo } from '../../../db';
import { profileOf, serviceOf } from '../../../db/core';
import { trackingOpensAt, trackingPhase } from '../../../domain/tracking';
import { useApp } from '../../../store';
import { C, R, SERIF } from '../../../theme';
import type { VisitEventType } from '../../../types';
import { fmtDate, fmtTimeMYT, timeAgo } from '../../../utils';

const STEPS: {
  type: VisitEventType;
  label: string;
  desc: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { type: 'kit_packed', label: 'Kit packed', desc: 'Specialist prepared their kit.', icon: 'bag-handle-outline' },
  { type: 'on_the_way', label: 'On the way', desc: 'Specialist is travelling to you.', icon: 'car-outline' },
  { type: 'arrived', label: 'Arrived', desc: 'Specialist reached your address.', icon: 'home-outline' },
  { type: 'in_service', label: 'In service', desc: 'Your appointment is underway.', icon: 'sparkles-outline' },
  { type: 'complete', label: 'Complete', desc: 'Visit finished.', icon: 'checkmark-done-outline' },
];

export default function TrackVisitScreen() {
  const app = useApp();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : params.id?.[0];
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);

  const u = app.user;
  if (!u) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  const b = app.db.bookings.find((x) => x.id === id && x.customerId === u.id);
  if (!b) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <TopBar back title="Track specialist" sub="At-home visit" />
        <Empty
          icon="navigate-outline"
          title="Booking not found"
          text="This visit isn't available on your account."
          action="Back to bookings"
          onAction={() => router.replace('/bookings')}
        />
      </View>
    );
  }
  if (b.locType !== 'customer') {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <TopBar back title="Track specialist" sub="At-home visit" />
        <Empty
          icon="navigate-outline"
          title="Not an at-home visit"
          text="Live tracking applies to at-home appointments only."
          action="Back to bookings"
          onAction={() => router.replace('/bookings')}
        />
      </View>
    );
  }

  const p = profileOf(b.providerId);
  const s = serviceOf(b.serviceId);
  const visit = repo.homeVisit(b.id);
  const events = repo.listVisitEvents(b.id);
  const eventByType = new Map(events.map((e) => [e.type, e]));
  const phase = trackingPhase(b, now);
  const loc = repo.visitLocation(b.id);
  const home = visit?.addressSnapshot;
  const opensAt = b.start ? trackingOpensAt(b.date, b.start) : null;
  const ended = phase === 'closed' && ['confirmed', 'completed', 'no_show'].includes(b.status);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar back title="Track specialist" sub={b.ref} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Card style={{ marginBottom: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {p ? <Avatar name={p.displayName} size={44} uri={p.photo || undefined} /> : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 15, color: C.ink, fontWeight: '700' }} numberOfLines={1}>{s?.name || 'At-home service'}</Text>
              <Text style={{ fontSize: 12, color: C.ink3 }} numberOfLines={1}>{p?.displayName || 'Your specialist'}</Text>
            </View>
            <Pill status={b.status} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: R.sm, padding: 9, paddingHorizontal: 10, marginTop: 10 }}>
            <Meta icon="calendar-outline" text={fmtDate(b.date)} />
            <Meta icon="time-outline" text={b.start ? `${b.start} MYT` : 'Time pending'} />
            {home ? <Meta icon="home-outline" text={home.label} /> : null}
          </View>
        </Card>

        {phase === 'waiting' ? (
          <View style={{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: R.lg, backgroundColor: C.amberBg, borderWidth: 1, borderColor: C.line, marginBottom: 12 }}>
            <View style={{ width: 36, height: 36, borderRadius: R.md, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="time-outline" size={18} color={C.amber} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.ink }}>Tracking opens soon</Text>
              <Text style={{ fontSize: 12, color: C.ink2, lineHeight: 17, marginTop: 2 }}>
                Live position sharing opens at {opensAt != null ? fmtTimeMYT(opensAt) : '—'} MYT, one hour before your appointment. Timeline updates appear here as your specialist progresses.
              </Text>
            </View>
          </View>
        ) : null}

        {phase === 'open' && loc && home ? (
          <Card style={{ marginBottom: 12, padding: 0, overflow: 'hidden' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 13, paddingTop: 12, paddingBottom: 9 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.green }} />
              <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: C.ink }}>Live tracking</Text>
              <Text style={{ fontSize: 11, color: C.ink3 }}>Updated {timeAgo(loc.updatedAt)}</Text>
            </View>
            <View style={{ paddingHorizontal: 12 }}>
              <MapCanvas
                pins={[{
                  id: loc.providerId,
                  lat: loc.lat,
                  lng: loc.lng,
                  title: p?.displayName || 'Your specialist',
                  sub: 'Approximate position',
                  label: 'Pro',
                }]}
                user={{ lat: home.lat, lng: home.lng, label: home.label }}
                selectedId={loc.providerId}
                height={230}
                hint="Approximate position (~110 m) · drag to pan"
              />
            </View>
            <Text style={{ fontSize: 11, color: C.ink3, lineHeight: 16, paddingHorizontal: 13, paddingVertical: 10 }}>
              {p?.displayName || 'Your specialist'} is sharing an approximate position (~110 m). It updates only while they keep sharing and the update is fresh.
            </Text>
          </Card>
        ) : null}

        {phase === 'open' && (!loc || !home) ? (
          <View style={{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: R.lg, backgroundColor: C.brand50, borderWidth: 1, borderColor: C.brand100, marginBottom: 12 }}>
            <View style={{ width: 36, height: 36, borderRadius: R.md, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="location-outline" size={18} color={C.brand700} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.ink }}>No live position right now</Text>
              <Text style={{ fontSize: 12, color: C.ink2, lineHeight: 17, marginTop: 2 }}>
                {p?.displayName || 'Your specialist'} has not shared a fresh position yet. Live location is optional — timeline updates still appear below.
              </Text>
            </View>
          </View>
        ) : null}

        {phase === 'closed' ? (
          <View style={{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: R.lg, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, marginBottom: 12 }}>
            <View style={{ width: 36, height: 36, borderRadius: R.md, backgroundColor: C.brand50, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={ended ? 'flag-outline' : 'lock-closed-outline'} size={18} color={C.brand700} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.ink }}>{ended ? 'Live tracking has ended' : 'Live tracking unavailable'}</Text>
              <Text style={{ fontSize: 12, color: C.ink2, lineHeight: 17, marginTop: 2 }}>
                {ended
                  ? 'This visit is no longer sharing a live position. The visit timeline stays below.'
                  : 'Live tracking runs only from one hour before a confirmed at-home visit until it finishes.'}
              </Text>
            </View>
          </View>
        ) : null}

        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
            <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', flex: 1 }}>Visit timeline</Text>
            <Text style={{ fontSize: 11, color: C.ink3 }}>{events.length}/5 updates</Text>
          </View>
          {STEPS.map((step, i) => {
            const ev = eventByType.get(step.type);
            const done = !!ev;
            return (
              <View key={step.type} style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ alignItems: 'center', width: 26 }}>
                  <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: done ? C.greenBg : C.bg, borderWidth: 1, borderColor: done ? C.green : C.line2, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={done ? 'checkmark' : step.icon} size={13} color={done ? C.green : C.ink3} />
                  </View>
                  {i < STEPS.length - 1 ? (
                    <View style={{ width: 2, flex: 1, backgroundColor: done ? C.green : C.line, marginVertical: 2 }} />
                  ) : null}
                </View>
                <View style={{ flex: 1, minWidth: 0, paddingBottom: i < STEPS.length - 1 ? 15 : 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: done ? C.ink : C.ink3 }}>{step.label}</Text>
                    <Text style={{ marginLeft: 'auto', fontSize: 11, color: done ? C.ink2 : C.ink3 }}>
                      {ev ? `${fmtTimeMYT(ev.occurredAt)} MYT` : 'Pending'}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 11.5, color: C.ink3, lineHeight: 16, marginTop: 2 }}>
                    {ev?.note || step.desc}
                  </Text>
                </View>
              </View>
            );
          })}
        </Card>

        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 7, marginTop: 12, paddingHorizontal: 4 }}>
          <Ionicons name="shield-checkmark-outline" size={14} color={C.ink3} style={{ marginTop: 1 }} />
          <Text style={{ flex: 1, fontSize: 11, color: C.ink3, lineHeight: 16 }}>
            Live location is approximate (~110 m), visible only from one hour before your visit until it ends. Sharing is optional; the map only shows a fresh position while your specialist is sharing.
          </Text>
        </View>
      </ScrollView>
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
