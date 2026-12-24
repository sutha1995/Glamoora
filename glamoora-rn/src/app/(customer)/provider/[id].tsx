import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { PGrid, PortfolioTile, ServiceRow } from '../../../components/cards';
import { ReportLink, ReportSheet, type ReportRequest } from '../../../components/report';
import { TopBar } from '../../../components/topbar';
import { Avatar, Card, Chip, Empty, Pill, Row, Sp, Stars } from '../../../components/ui';
import { activeServicesOf, availMap, catOf, isFav, me, providerSlots, profileOf, reviewsOf, serviceOf, toggleFavourite, userById } from '../../../db/core';
import { useApp } from '../../../store';
import { C, R, SERIF } from '../../../theme';
import { publicProviderLocation } from '../../../provideraddress';
import { addDays, dISO, haversine, parseISO, timeAgo, todayISO } from '../../../utils';

export default function ProviderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const app = useApp();
  const [tab, setTab] = useState<'services' | 'portfolio' | 'reviews' | 'hours'>('services');
  const [report, setReport] = useState<ReportRequest | null>(null);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const p = profileOf(id);
  const appVersion = app.version;

  const data = useMemo(() => {
    if (!p) return null;
    return {
      svcs: activeServicesOf(p.id),
      port: app.db.portfolio.filter((x) => x.providerId === p.id),
      revs: reviewsOf(p.id),
      am: availMap(p.id),
      dist: me() ? haversine(me()!.lat, me()!.lng, p.lat, p.lng) : 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, app.db, appVersion]);
  useEffect(() => {
    if (id) app.track('provider_view', { name: p?.displayName || '' }, { providerId: id });
    // Fire once per profile opened, not on every re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const u = me();
  if (!p || !data || !u) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  const fav = u.role === 'customer' && isFav(u.id, p.id);
  const suspended = p.verification === 'suspended';
  const openToday = !!data.am[parseISO(todayISO()).getDay()];

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar back title={p.displayName} sub={publicProviderLocation(p.addr)} />
      <ScrollView contentContainerStyle={{ paddingBottom: 110 , width: '100%', maxWidth: 560, alignSelf: 'center' }} showsVerticalScrollIndicator={false}>
        {/* Phone-like column: on web the window is wide, so cap the width and centre it */}
        <View style={{ width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 16 }}>
        {/* Slim editorial banner */}
        <LinearGradient
          colors={[C.brand, C.brand800]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ height: 104, marginTop: 16, borderRadius: R.xl, overflow: 'hidden', justifyContent: 'flex-end', padding: 14 }}
        >
          <Ionicons name="sparkles" size={120} color="rgba(255,255,255,0.10)" style={{ position: 'absolute', right: -18, bottom: -30 }} />
          <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 10, fontWeight: '700', letterSpacing: 1.6, textTransform: 'uppercase' }}>
            Glamoora mobile artist
          </Text>
        </LinearGradient>

        <View style={{ alignItems: 'center', marginTop: -42 }}>
          <View style={{ padding: 3, borderRadius: 999, backgroundColor: C.bg }}>
            <Avatar name={p.displayName} size={84} uri={p.photo || undefined} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <Text style={{ fontFamily: SERIF, fontSize: 23, color: C.ink, letterSpacing: -0.4 }}>{p.displayName}</Text>
            {p.verification === 'verified' && <Pill status="verified" />}
          </View>
          <Row style={{ gap: 6, marginTop: 6 }}>
            <Stars n={Math.round(p.avg)} size={13} />
            <Text style={{ color: C.ink, fontWeight: '700', fontSize: 13 }}>{p.avg.toFixed(1)}</Text>
            <Text style={{ color: C.ink3, fontSize: 12 }}>({p.reviewCount}) · {data.dist.toFixed(1)} km</Text>
          </Row>
          {p.verification === 'pending' ? <View style={{ marginTop: 6 }}><Pill status="pending" label="Verification pending" /></View> : null}
          <Text style={{ color: C.ink2, fontSize: 13, textAlign: 'center', marginTop: 12, paddingHorizontal: 24, lineHeight: 20 }}>{p.bio}</Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
            {p.categoryIds.map((cid) => {
              const c = catOf(cid);
              return c ? <Chip key={cid}>{c.name}</Chip> : null;
            })}
          </View>
          {p.hasMassageChair ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, backgroundColor: C.brand50, borderWidth: 1, borderColor: C.brand100, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
              <Ionicons name="bed-outline" size={14} color={C.brand700} />
              <Text style={{ fontSize: 12, fontWeight: '600', color: C.brand700 }}>Massage chair available</Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, alignItems: 'center' }}>
            {u.role === 'customer' && (
              <Pressable
                onPress={() => { toggleFavourite(u.id, p.id); app.bump(); }}
                accessibilityLabel="Favourite"
                style={{ width: 40, height: 40, borderRadius: R.md, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name={fav ? 'heart' : 'heart-outline'} size={18} color={fav ? C.brand : C.ink2} />
              </Pressable>
            )}
            {u.role === 'customer' && !suspended ? (
              <Pressable
                onPress={() => setReport({ targetType: 'provider', targetId: p.id, label: p.displayName })}
                accessibilityLabel="Report"
                style={{ width: 40, height: 40, borderRadius: R.md, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name="flag-outline" size={17} color={C.ink3} />
              </Pressable>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 40, borderRadius: R.md, backgroundColor: openToday ? C.greenBg : '#EDE7DC' }}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: openToday ? C.green : C.ink3 }} />
              <Text style={{ fontSize: 12.5, color: openToday ? C.green : C.ink3, fontWeight: '600' }}>{openToday ? 'Open today' : 'Closed today'}</Text>
            </View>
          </View>
        </View>

        {suspended ? (
          <View style={{ marginTop: 16, backgroundColor: C.redBg, borderRadius: R.md, padding: 11 }}>
            <Text style={{ color: C.red, fontSize: 13 }}>This professional is currently suspended and cannot receive bookings.</Text>
          </View>
        ) : null}

        {/* Underline tabs */}
        <View style={{ flexDirection: 'row', gap: 22, marginTop: 20, marginBottom: 16, borderBottomWidth: 1, borderBottomColor: C.line }}>
          {(['services', 'portfolio', 'reviews', 'hours'] as const).map((t) => (
            <Pressable key={t} onPress={() => setTab(t)} style={{ paddingVertical: 11 }}>
              <Text style={{ color: tab === t ? C.ink : C.ink3, fontWeight: '600', fontSize: 12.5, textTransform: 'capitalize' }}>{t}</Text>
              {tab === t && <View style={{ position: 'absolute', left: 0, right: 0, bottom: -1, height: 2, borderRadius: 2, backgroundColor: C.brand }} />}
            </Pressable>
          ))}
        </View>

        <View>
          {tab === 'services' ? (
            <Card flush>
              {data.svcs.length ? (
                data.svcs.map((s) => <ServiceRow key={s.id} providerId={p.id} serviceId={s.id} bookable={!suspended} />)
              ) : (
                <Empty icon="pricetag-outline" title="No services yet" text="This professional hasn't listed services." />
              )}
            </Card>
          ) : tab === 'portfolio' ? (
            data.port.length ? <PGrid items={data.port} onItem={(i) => setLightbox(i)} /> : <Empty icon="images-outline" title="No portfolio yet" text="Work samples will appear here." />
          ) : tab === 'reviews' ? (
            <View>
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 12 }}>
                <Text style={{ fontFamily: SERIF, fontSize: 34, color: C.ink, letterSpacing: -0.5 }}>{p.avg.toFixed(1)}</Text>
                <View>
                  <Stars n={Math.round(p.avg)} size={14} />
                  <Text style={{ color: C.ink3, fontSize: 12, marginTop: 3 }}>{p.reviewCount} reviews</Text>
                </View>
              </Card>
              {data.revs.length ? (
                <Card flush>
                  {data.revs.map((r) => {
                    const cu = userById(r.customerId);
                    return (
                      <View key={r.id} style={{ padding: 14, borderBottomWidth: 1, borderBottomColor: C.line }}>
                        <Row style={{ gap: 8 }}>
                          <Avatar name={cu?.name || 'Guest'} size={30} />
                          <Text style={{ fontWeight: '600', fontSize: 13, color: C.ink }}>{cu ? cu.name.split(' ')[0] : 'Guest'}</Text>
                          <Stars n={r.rating} size={11} />
                          <Sp />
                          <Text style={{ color: C.ink3, fontSize: 11 }}>{timeAgo(r.createdAt)}</Text>
                        </Row>
                        {r.comment ? <Text style={{ fontSize: 12.5, color: C.ink2, marginTop: 6, lineHeight: 18 }}>{r.comment}</Text> : null}
                        {u.role === 'customer' && r.customerId !== u.id ? (
                          <View style={{ marginTop: 7, alignSelf: 'flex-end' }}>
                            <ReportLink onPress={() => setReport({ targetType: 'review', targetId: r.id, label: `${r.rating}-star review on ${p.displayName}` })} />
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </Card>
              ) : (
                <Empty icon="star-outline" title="No reviews yet" text="Reviews appear after completed bookings." />
              )}
            </View>
          ) : (
            <Card flush>
              {Array.from({ length: 7 }, (_, i) => addDays(new Date(), i)).map((d, i) => {
                const iso = dISO(d);
                const w = data.am[d.getDay()];
                const name = i === 0 ? 'Today' : parseISO(iso).toLocaleDateString('en-MY', { weekday: 'long' });
                if (!w) return <HourRow key={iso} name={name} right={<Text style={{ color: C.ink3, fontSize: 12 }}>Closed</Text>} />;
                const svc0 = data.svcs[0];
                const n = svc0 ? providerSlots(p.id, svc0.id, iso).length : 0;
                return (
                  <HourRow
                    key={iso}
                    name={name}
                    mid={<Text style={{ color: C.ink2, fontSize: 13 }}>{w.start}–{w.end}</Text>}
                    right={
                      !data.svcs.length ? <Text style={{ color: C.ink3, fontSize: 11, fontWeight: '600' }}>—</Text>
                      : n === 0 ? <Text style={{ color: C.amber, fontSize: 11, fontWeight: '600' }}>Fully booked</Text>
                      : <Text style={{ color: C.green, fontSize: 11, fontWeight: '600' }}>{n} slots</Text>
                    }
                  />
                );
              })}
            </Card>
          )}
        </View>
        </View>
      </ScrollView>

      {lightbox !== null && data.port[lightbox] ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 150, backgroundColor: 'rgba(20,16,13,0.78)', justifyContent: 'center', padding: 22 }}>
          <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setLightbox(null)} />
          <View style={{ alignItems: 'center' }}>
            <View style={{ width: '100%', maxWidth: 320 }}>
              <PortfolioTile item={data.port[lightbox]} />
            </View>
            <Text style={{ color: C.white, fontSize: 13.5, marginTop: 12, textAlign: 'center' }}>
              {data.port[lightbox].caption || p.displayName}
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 11.5, marginTop: 3 }}>
              {serviceOf(data.port[lightbox].serviceId)?.name || p.displayName}
            </Text>
            <View style={{ flexDirection: 'row', gap: 9, marginTop: 16 }}>
              <Pressable onPress={() => setLightbox(null)} style={{ backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10 }}>
                <Text style={{ color: C.white, fontSize: 12.5, fontWeight: '600' }}>Close</Text>
              </Pressable>
              {u.role === 'customer' ? (
                <Pressable
                  onPress={() => { const it = data.port[lightbox]; setLightbox(null); setReport({ targetType: 'portfolio', targetId: it.id, label: it.caption || p.displayName }); }}
                  style={{ backgroundColor: C.white, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10 }}
                >
                  <Text style={{ color: C.red, fontSize: 12.5, fontWeight: '600' }}>Report artwork</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      ) : null}

      {report ? <ReportSheet request={report} onClose={() => setReport(null)} /> : null}
    </View>
  );
}
function HourRow({ name, mid, right }: { name: string; mid?: React.ReactNode; right: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line, paddingHorizontal: 16 }}>
      <Text style={{ color: C.ink, fontWeight: '600', fontSize: 13, width: 92 }}>{name}</Text>
      <View style={{ flex: 1 }}>{mid}</View>
      {right}
    </View>
  );
}
