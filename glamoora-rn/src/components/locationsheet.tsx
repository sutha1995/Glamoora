/**
 * Location picker for "nearby" searches (PRD Â§6).
 *
 * Three ways to say where you are:
 *  1. live GPS location (most accurate, nothing stored),
 *  2. a saved private address (ARD-CUST-01/03, collected here),
 *  3. an address typed by hand, anchored to the nearest service area.
 *
 * Coordinates feed every "near me" ranking; the full address line is
 * restricted data â€” only the owner (and admins, for support) can read it.
 */
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View, type ViewStyle } from 'react-native';
import { listCustomerAddresses, saveCustomerAddress, updateUserLocation } from '../db/core';
import { MALAYSIAN_STATES } from '../data/geo';
import { AREAS } from '../data/seed';
import { geocodeAddress } from '../geo';
import { useApp } from '../store';
import { C, R, SERIF } from '../theme';
import type { AnalyticsEventName, User } from '../types';
import { haversine } from '../utils';

function nearestArea(lat: number, lng: number): string {
  let best = AREAS[0];
  let bestD = Infinity;
  for (const a of AREAS) {
    const d = haversine(lat, lng, a.lat, a.lng);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return best.name;
}

/** Area code -> state name; seed areas are all KL/Selangor. */
const AREA_STATE: Record<string, string> = { KL: 'Kuala Lumpur', SY: 'Selangor' };
/** The seeded service areas only cover KL/Selangor â€” the fine-grained map
    anchor is offered for those states; everywhere else anchors to the state
    capital's coordinates. */
const AREA_STATES = ['Kuala Lumpur', 'Selangor'];

/** The cached user object is a repo-managed snapshot; location updates are
    written here (module scope) and persisted, then the store re-renders. */
function setUserLocation(u: User, areaName: string, lat: number, lng: number): void {
  updateUserLocation(u.id, areaName, lat, lng);
}

async function runLive(
  u: User,
  track: (name: AnalyticsEventName, meta?: Record<string, string | number | boolean>) => void,
  onDone: () => void,
  onErr: (msg: string) => void
): Promise<void> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) {
      onErr('Location permission is off â€” type your address below instead.');
      return;
    }
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    setUserLocation(u, nearestArea(lat, lng).split(',')[0] + ' Â· live', lat, lng);
    track('search', { from: 'live_location' });
    onDone();
  } catch {
    onErr('Could not read your location â€” type your address below instead.');
  }
}

export function LocationSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const u = app.user;
  const [mode, setMode] = useState<'menu' | 'manual'>('menu');
  const [unit, setUnit] = useState('');
  const [street, setStreet] = useState('');
  const [postcode, setPostcode] = useState('');
  const [city, setCity] = useState('');
  const [stateSel, setStateSel] = useState('Kuala Lumpur');
  const [area, setArea] = useState(u?.area || AREAS[0].name);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!u) return null;

  const saved = listCustomerAddresses(u.id);

  const saveManual = async () => {
    setErr(null);
    if (!street.trim()) {
      setErr('Fill in your street.');
      return;
    }
    if (postcode.trim() && !/^\d{5}$/.test(postcode.trim())) {
      setErr('Postcode must be 5 digits, e.g. 50200.');
      return;
    }
    if (!city.trim()) {
      setErr('Pick or type your city.');
      return;
    }
    const sel = area ? AREAS.find((x) => x.name === area) : undefined;
    const addressLine = [unit.trim(), street.trim(), [postcode.trim(), city.trim()].filter(Boolean).join(' '), stateSel].filter(Boolean).join(', ');
    setBusy(true);
    const geo = await geocodeAddress(addressLine);
    setBusy(false);
    if (!geo) {
      setErr('We could not verify that address. Check the street, city and state, then try again.');
      return;
    }
    const lat = geo.lat;
    const lng = geo.lng;
    const label = sel?.name ?? nearestArea(lat, lng);
    const r = await saveCustomerAddress(u.id, {
      label: 'Home',
      addressLine,
      lat,
      lng,
      instructions: '',
    });
    if (r.err) {
      setErr(r.err);
      return;
    }
    app.track('address_saved', { label: 'Home', area: label });
    setUserLocation(u, label, lat, lng);
    app.bump();
    onClose();
  };

  const pickSaved = async (a: ReturnType<typeof listCustomerAddresses>[number]) => {
    setErr(null);
    setBusy(true);
    const geo = await geocodeAddress(a.addressLine);
    setBusy(false);
    const lat = geo?.lat ?? a.lat;
    const lng = geo?.lng ?? a.lng;
    setUserLocation(u, nearestArea(lat, lng), lat, lng);
    app.bump();
    onClose();
  };

  return (
    <View style={overlay}>
      <Pressable style={backdrop} onPress={onClose} />
      <View style={sheet}>
        <Text style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600' }}>
          Where are you searching from?
        </Text>
        <Text style={{ fontSize: 12, color: C.ink3, marginTop: 4, marginBottom: 12 }}>
          This sets the centre for every nearby result.
        </Text>

        {mode === 'menu' ? (
          <>
            <Pressable
              onPress={() => {
                setBusy(true);
                void runLive(u, app.track, () => { app.bump(); setBusy(false); onClose(); }, (m) => { setBusy(false); setErr(m); });
              }}
              disabled={busy}
              style={option}
            >
              <View style={[optIcon, { backgroundColor: C.brand50 }]}>
                {busy ? <ActivityIndicator size="small" color={C.brand700} /> : <Ionicons name="navigate" size={18} color={C.brand700} />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '700' }}>Use my live location</Text>
                <Text style={{ fontSize: 11.5, color: C.ink3 }}>GPS â€” most accurate. Not stored.</Text>
              </View>
              <Ionicons name="chevron-forward" size={15} color={C.ink3} />
            </Pressable>

            {saved.map((a) => (
              <Pressable
                key={a.id}
                disabled={busy}
                onPress={() => void pickSaved(a)}
                style={option}
              >
                <View style={[optIcon, { backgroundColor: C.goldBg }]}>
                  <Ionicons name="home-outline" size={18} color={C.gold} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '700' }}>{a.label} Â· {a.addressLine}</Text>
                  <Text style={{ fontSize: 11.5, color: C.ink3 }} numberOfLines={1}>{nearestArea(a.lat, a.lng)} Â· saved address</Text>
                </View>
                <Ionicons name="chevron-forward" size={15} color={C.ink3} />
              </Pressable>
            ))}

            <Pressable onPress={() => setMode('manual')} style={option}>
              <View style={[optIcon, { backgroundColor: C.greenBg }]}>
                <Ionicons name="create-outline" size={18} color={C.green} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '700' }}>Enter an address</Text>
                <Text style={{ fontSize: 11.5, color: C.ink3 }}>Saved privately to your account.</Text>
              </View>
              <Ionicons name="chevron-forward" size={15} color={C.ink3} />
            </Pressable>
          </>
        ) : (
          <>
            <Text style={lbl}>Unit / house no.</Text>
            <TextInput
              style={inp}
              value={unit}
              onChangeText={setUnit}
              placeholder="e.g. A-12-3 or 27"
              placeholderTextColor={C.ink3}
            />
            <Text style={lbl}>Street</Text>
            <TextInput
              style={inp}
              value={street}
              onChangeText={setStreet}
              placeholder="e.g. Jalan Ampang"
              placeholderTextColor={C.ink3}
            />
            <Text style={lbl}>Postcode (for accurate map position)</Text>
            <TextInput
              style={inp}
              value={postcode}
              onChangeText={(v) => setPostcode(v.replace(/\D/g, '').slice(0, 5))}
              placeholder="e.g. 50200"
              placeholderTextColor={C.ink3}
              keyboardType="number-pad"
              maxLength={5}
            />
            <Text style={lbl}>City</Text>
            <TextInput
              style={inp}
              value={city}
              onChangeText={setCity}
              placeholder="Pick below or type your city"
              placeholderTextColor={C.ink3}
            />
            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 132, marginTop: 6 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 4 }}>
              {(MALAYSIAN_STATES.find((s) => s.name === stateSel)?.cities || []).map((cty) => (
                <Pressable
                  key={cty}
                  onPress={() => setCity(cty)}
                  style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, backgroundColor: city === cty ? C.brand : C.white, borderColor: city === cty ? C.brand : C.line2 }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: city === cty ? C.white : C.ink2 }}>{cty}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Text style={lbl}>State</Text>
            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 96 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 4 }}>
              {MALAYSIAN_STATES.map((s) => (
                <Pressable
                  key={s.name}
                  onPress={() => { setStateSel(s.name); setArea(''); }}
                  style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, backgroundColor: stateSel === s.name ? C.brand : C.white, borderColor: stateSel === s.name ? C.brand : C.line2 }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: stateSel === s.name ? C.white : C.ink2 }}>{s.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
            {AREA_STATES.includes(stateSel) ? (
              <>
                <Text style={lbl}>Nearest area (anchors the map)</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                  {AREAS.filter((a) => AREA_STATE[a.name.split(',')[1]?.trim()] === stateSel).map((a) => (
                    <Pressable
                      key={a.name}
                      onPress={() => {
                        setArea(a.name);
                        if (!city.trim()) setCity(a.name.split(',')[0]);
                      }}
                      style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, backgroundColor: area === a.name ? C.brand : C.white, borderColor: area === a.name ? C.brand : C.line2 }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '600', color: area === a.name ? C.white : C.ink2 }}>{a.name}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}
            <Text style={{ fontSize: 11, color: C.ink3, marginTop: 8, lineHeight: 15 }}>
              Your full address is private â€” only you (and Glamoora support) can see it. Providers only
              ever receive it with a confirmed at-home booking.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Pressable style={[btnO, { flex: 1 }]} onPress={() => { setMode('menu'); setErr(null); }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: C.ink2 }}>Back</Text>
              </Pressable>
              <Pressable style={[btnP, { flex: 1 }]} onPress={saveManual}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: C.white }}>Save &amp; use</Text>
              </Pressable>
            </View>
          </>
        )}

        {err ? (
          <View style={{ backgroundColor: C.redBg, borderRadius: R.md, padding: 11, marginTop: 12 }}>
            <Text style={{ color: C.red, fontSize: 12.5 }}>{err}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const overlay: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 120, backgroundColor: 'rgba(28,24,21,0.45)' };
const backdrop: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
const sheet: ViewStyle = {
  position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: C.bg,
  borderTopWidth: 1, borderColor: C.line, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl,
  padding: 18, paddingBottom: 34,
};
const option: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11, paddingHorizontal: 12,
  borderRadius: R.md, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, marginBottom: 8,
};
const optIcon: ViewStyle = { width: 38, height: 38, borderRadius: R.md, alignItems: 'center', justifyContent: 'center' };
const lbl = { fontSize: 11, fontWeight: '600' as const, color: C.ink3, textTransform: 'uppercase' as const, letterSpacing: 0.7, marginBottom: 6, marginTop: 10 };
const inp = { borderWidth: 1, borderColor: C.line2, borderRadius: R.md, backgroundColor: C.white, padding: 11, paddingHorizontal: 13, fontSize: 14, color: C.ink } as const;
const btnO: ViewStyle = { alignItems: 'center', paddingVertical: 12, borderRadius: 999, borderWidth: 1, borderColor: C.line2, backgroundColor: C.white };
const btnP: ViewStyle = { alignItems: 'center', paddingVertical: 12, borderRadius: 999, backgroundColor: C.act };
