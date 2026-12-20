import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { ProviderLiveShare } from '../../components/livetracking';
import { gmapsDirections, tujuDirections, wazeDirections } from '../../components/mapshare';
import { TopBar } from '../../components/topbar';
import { Btn, Pill } from '../../components/ui';
import { removeBlocked, serviceOf, userById } from '../../db/core';
import { repo } from '../../db';
import { useApp } from '../../store';
import { C, R } from '../../theme';
import { addDays, dISO, todayISO } from '../../utils';

export default function CalendarScreen() {
  const app = useApp();
  const [offset, setOffset] = useState(0);
  const p = app.db.profiles.find((x) => x.userId === app.user?.id);
  const t0 = todayISO();

  const monday = useMemo(() => {
    const d = new Date();
    const day = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - day + offset * 7);
    return d;
  }, [offset]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(monday, i)), [monday]);

  if (!p) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  const label =
    days[0].toLocaleDateString('en-MY', { day: 'numeric', month: 'short' }) +
    ' – ' +
    days[6].toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar back title="Calendar" sub={label} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 , width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <Pressable onPress={() => setOffset((o) => o - 1)} style={{ backgroundColor: C.white, borderWidth: 1, borderColor: C.line2, borderRadius: R.md, width: 40, height: 34, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="chevron-back" size={16} color={C.ink} />
          </Pressable>
          <Text style={{ flex: 1, textAlign: 'center', fontWeight: '700', color: C.ink, fontSize: 13.5 }}>{label}</Text>
          <Pressable onPress={() => setOffset((o) => o + 1)} style={{ backgroundColor: C.white, borderWidth: 1, borderColor: C.line2, borderRadius: R.md, width: 40, height: 34, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="chevron-forward" size={16} color={C.ink} />
          </Pressable>
        </View>

        {days.map((d) => {
          const iso = dISO(d);
          const isToday = iso === t0;
          const bs = app.db.bookings.filter((b) => b.providerId === p.id && b.date === iso).sort((a, b) => a.start!.localeCompare(b.start!));
          const bl = app.db.blocked.filter((k) => k.providerId === p.id && k.start.slice(0, 10) === iso);
          const w = app.db.availability.find((a) => a.providerId === p.id && a.active && a.day === d.getDay());
          return (
            <View key={iso} style={{ backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: R.lg, overflow: 'hidden', marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: isToday ? C.brand : C.bg, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <Text style={{ fontWeight: '700', fontSize: 13, color: isToday ? C.white : C.ink }}>
                  {d.toLocaleDateString('en-MY', { weekday: 'long' })} {d.getDate()}
                  {isToday ? ' · Today' : ''}
                </Text>
                <Text style={{ marginLeft: 'auto', fontWeight: '600', fontSize: 11, color: isToday ? 'rgba(255,255,255,0.8)' : C.ink3 }}>
                  {w ? w.start + '–' + w.end : 'Closed'}
                </Text>
              </View>
              {bl.map((k) => (
                <View key={k.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.line, backgroundColor: '#FBF3F0' }}>
                  <Text style={{ fontWeight: '700', color: C.ink, width: 44, fontSize: 12 }}>{k.start.slice(11, 16)}</Text>
                  <Text style={{ flex: 1, color: C.ink2, fontSize: 12.5 }} numberOfLines={1}>
                    Blocked · {k.reason}
                  </Text>
                  <Btn
                    label="Remove"
                    variant="o"
                    size="xs"
                    onPress={() => {
                      removeBlocked(k.id);
                      app.bump();
                    }}
                  />
                </View>
              ))}
              {bs.map((b) => {
                const s = serviceOf(b.serviceId);
                const cu = userById(b.customerId);
                const visit = b.locType === 'customer' ? repo.homeVisit(b.id) : undefined;
                return (
                  <View key={b.id} style={{ borderBottomWidth: 1, borderBottomColor: C.line }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, paddingVertical: 9 }}>
                      <Text style={{ fontWeight: '700', color: C.ink, width: 44, fontSize: 12 }}>{b.start}</Text>
                      <Text style={{ flex: 1, color: C.ink2, fontSize: 12.5 }} numberOfLines={1}>
                        {s?.name} — {cu?.name}
                      </Text>
                      <Pill status={b.status} />
                    </View>
                    {visit && b.status !== 'cancelled' && b.status !== 'rejected' ? (
                      <SharedAddressRow
                        label={visit.addressSnapshot.label}
                        line={visit.addressSnapshot.addressLine}
                        lat={visit.addressSnapshot.lat}
                        lng={visit.addressSnapshot.lng}
                      />
                    ) : null}
                    {b.parkingInstructions && b.status !== 'cancelled' && b.status !== 'rejected' ? (
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 7, paddingHorizontal: 12, paddingBottom: 9, paddingTop: 2, backgroundColor: C.bg }}>
                        <Ionicons name="car-outline" size={13} color={C.ink2} style={{ marginTop: 1 }} />
                        <Text style={{ flex: 1, fontSize: 11, color: C.ink2, lineHeight: 16 }}>
                          <Text style={{ fontWeight: '600', color: C.ink }}>Parking: </Text>{b.parkingInstructions}
                        </Text>
                      </View>
                    ) : null}
                    {visit && b.status === 'confirmed' ? <ProviderLiveShare booking={b} /> : null}
                  </View>
                );
              })}
              {!bs.length && !bl.length ? (
                <Text style={{ color: C.ink3, fontSize: 12.5, paddingHorizontal: 12, paddingVertical: 10 }}>
                  {w ? 'No bookings — free to take requests.' : 'Closed this day.'}
                </Text>
              ) : null}
            </View>
          );
        })}

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 6, flexWrap: 'wrap' }}>
          <Legend c={C.amberBg} t="Pending" />
          <Legend c={C.greenBg} t="Booked" />
          <Legend c="#F5E6E0" t="Blocked" />
        </View>
      </ScrollView>
    </View>
  );
}
function Legend({ c, t }: { c: string; t: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: c, borderWidth: 1, borderColor: C.line2 }} />
      <Text style={{ fontSize: 11, color: C.ink3 }}>{t}</Text>
    </View>
  );
}

/**
 * The customer's address travels only to confirmed participants. Inside the
 * app it shows in full; the Maps / Waze / TuJu handoff passes approximated
 * street-level coordinates so the exact doorstep stays private.
 */
function SharedAddressRow({ label, line, lat, lng }: { label: string; line: string; lat: number; lng: number }) {
  return (
    <View style={{ paddingHorizontal: 12, paddingBottom: 10, paddingTop: 3, gap: 7, backgroundColor: C.brand50 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name="home-outline" size={13} color={C.brand700} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 11, color: C.ink, fontWeight: '600' }} numberOfLines={1}>
            Shared address · {label}
          </Text>
          <Text style={{ fontSize: 11, color: C.ink2 }} numberOfLines={1}>{line}</Text>
        </View>
      </View>
      <Text style={{ fontSize: 10.5, color: C.ink3, lineHeight: 15 }}>
        Navigation opens approximate coordinates (~110 m). The exact address stays in-app.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <NavAction label="Google Maps" icon="map-outline" a11y="Open the approximate location in Google Maps" onPress={() => void Linking.openURL(gmapsDirections(lat, lng))} />
        <NavAction label="Waze" icon="navigate-outline" a11y="Open the approximate location in Waze" onPress={() => void Linking.openURL(wazeDirections(lat, lng))} />
        <NavAction label="TuJu" icon="navigate" a11y="Open the approximate location in TuJu" onPress={() => void Linking.openURL(tujuDirections(lat, lng))} />
      </View>
    </View>
  );
}

function NavAction({ label, icon, a11y, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; a11y: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      style={({ pressed }) => ({
        flexGrow: 1,
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        backgroundColor: C.white,
        borderWidth: 1,
        borderColor: C.line2,
        borderRadius: R.pill,
        paddingHorizontal: 11,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Ionicons name={icon} size={13} color={C.ink2} />
      <Text style={{ fontSize: 11, color: C.ink2, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}
