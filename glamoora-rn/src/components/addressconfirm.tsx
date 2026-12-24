import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { MALAYSIAN_STATES } from '../data/geo';
import { AREAS } from '../data/seed';
import { listCustomerAddresses, saveCustomerAddress, updateUserLocation } from '../db/core';
import { haversine } from '../utils';
import { geocodeAddress, reverseGeocode } from '../geo';
import { useApp } from '../store';
import { C, R, SERIF } from '../theme';
import type { CustomerAddress } from '../types';
import { Btn } from './ui';

export interface ConfirmedAddress {
  label: string;
  addressLine: string;
  lat: number;
  lng: number;
}

/** Checkout address picker: saved address, live GPS, or a newly entered address. */
export function AddressConfirmModal({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: (address: ConfirmedAddress) => void;
}) {
  const app = useApp();
  const [view, setView] = useState<'menu' | 'manual'>('menu');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [unit, setUnit] = useState('');
  const [street, setStreet] = useState('');
  const [postcode, setPostcode] = useState('');
  const [city, setCity] = useState('');
  const [stateSel, setStateSel] = useState('Kuala Lumpur');
  const u = app.user;
  if (!u) return null;

  const saved = listCustomerAddresses(u.id);
  const applyConfirmed = (a: ConfirmedAddress) => {
    updateUserLocation(u.id, nearestAreaLabel(a.lat, a.lng), a.lat, a.lng);
    app.bump();
    onConfirm(a);
  };
  const stateCities = MALAYSIAN_STATES.find((s) => s.name === stateSel)?.cities || [];

  const pickSaved = async (address: CustomerAddress) => {
    setErr(null);
    setBusy(address.id);
    const geo = await geocodeAddress(address.addressLine);
    setBusy(null);
    applyConfirmed({
      label: address.label,
      addressLine: address.addressLine,
      lat: geo?.lat ?? address.lat,
      lng: geo?.lng ?? address.lng,
    });
  };

  const pickLive = async () => {
    setErr(null);
    setBusy('live');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setBusy(null);
        setErr('Location permission is off - enter your address below instead.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const { latitude, longitude } = pos.coords;
      const line = await reverseGeocode(latitude, longitude);
      setBusy(null);
      if (!line) {
        setErr('Could not read a street address from your location - enter it below instead.');
        return;
      }
      applyConfirmed({ label: 'Current location', addressLine: line, lat: latitude, lng: longitude });
    } catch {
      setBusy(null);
      setErr('Could not read your location - enter your address below instead.');
    }
  };

  const saveManual = async () => {
    setErr(null);
    if (!street.trim()) {
      setErr('Enter your street and house/building number.');
      return;
    }
    if (!/^\d{5}$/.test(postcode.trim())) {
      setErr('Enter a 5-digit postcode, e.g. 50200.');
      return;
    }
    if (!city.trim()) {
      setErr('Pick or type your city.');
      return;
    }
    setBusy('manual');
    const geo = await geocodeAddress(`${street.trim()}, ${postcode.trim()} ${city.trim()}, ${stateSel}`);
    if (!geo) {
      setBusy(null);
      setErr('We could not verify that address. Check the street, postcode and city, then try again.');
      return;
    }
    const addressLine = [unit.trim(), street.trim(), `${postcode.trim()} ${city.trim()}`, stateSel]
      .filter(Boolean)
      .join(', ');
    const label = saved.some((a) => a.label === 'Home') ? `Address ${saved.length + 1}` : 'Home';
    const r = await saveCustomerAddress(u.id, {
      label,
      addressLine,
      lat: geo.lat,
      lng: geo.lng,
      instructions: '',
    });
    setBusy(null);
    if (r.err) {
      setErr(r.err);
      return;
    }
    app.track('address_saved', { label, area: city.trim() });
    applyConfirmed({ label, addressLine, lat: geo.lat, lng: geo.lng });
  };

  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={overlay}>
          <Pressable
            style={backdrop}
            onPress={() => { if (!busy) onClose(); }}
            accessibilityLabel="Close address picker"
          />
          <View style={sheet}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600' }}>
                  {view === 'menu' ? 'Confirm your address' : 'Enter your address'}
                </Text>
                <Text style={{ fontSize: 12, color: C.ink3, marginTop: 4, lineHeight: 17 }}>
                  {view === 'menu'
                    ? 'Pick a saved address, use your current location, or add a new one.'
                    : 'We verify the address to calculate the distance and travel fee accurately.'}
                </Text>
              </View>
              <Pressable
                onPress={onClose}
                disabled={!!busy}
                style={closeBtn}
                accessibilityRole="button"
                accessibilityLabel="Close address picker"
              >
                <Ionicons name="close" size={20} color={C.ink2} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 10 }}
              style={{ flexGrow: 0 }}
            >
              {view === 'menu' ? (
                <>
                  {saved.length ? (
                    <>
                      <Text style={lbl}>Saved addresses</Text>
                      {saved.map((a) => (
                        <Pressable
                          key={a.id}
                          onPress={() => void pickSaved(a)}
                          disabled={!!busy}
                          accessibilityRole="button"
                          accessibilityLabel={`Use ${a.label} address`}
                          style={option}
                        >
                          <View style={[optIcon, { backgroundColor: C.goldBg }]}>
                            <Ionicons name="home-outline" size={18} color={C.gold} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '700' }}>{a.label}</Text>
                            <Text style={{ fontSize: 12, color: C.ink2, lineHeight: 17, marginTop: 2 }}>{a.addressLine}</Text>
                          </View>
                          {busy === a.id ? (
                            <ActivityIndicator size="small" color={C.brand700} />
                          ) : (
                            <Text style={{ fontSize: 12.5, color: C.brand, fontWeight: '700' }}>Use</Text>
                          )}
                        </Pressable>
                      ))}
                    </>
                  ) : null}

                  <Pressable
                    onPress={() => void pickLive()}
                    disabled={!!busy}
                    accessibilityRole="button"
                    accessibilityLabel="Use my current location"
                    style={option}
                  >
                    <View style={[optIcon, { backgroundColor: C.brand50 }]}>
                      {busy === 'live'
                        ? <ActivityIndicator size="small" color={C.brand700} />
                        : <Ionicons name="navigate" size={18} color={C.brand700} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '700' }}>Use my current location</Text>
                      <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 2 }}>GPS - most accurate for distance</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={C.ink3} />
                  </Pressable>

                  <Pressable
                    onPress={() => { setView('manual'); setErr(null); }}
                    disabled={!!busy}
                    accessibilityRole="button"
                    accessibilityLabel="Enter a new address"
                    style={option}
                  >
                    <View style={[optIcon, { backgroundColor: C.greenBg }]}>
                      <Ionicons name="create-outline" size={18} color={C.green} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '700' }}>Enter a new address</Text>
                      <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 2 }}>Saved privately to your account</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={C.ink3} />
                  </Pressable>

                  <Text style={privacy}>
                    We only use your confirmed address to work out the distance and travel fee. It is not shown publicly.
                  </Text>
                </>
              ) : (
                <>
                  <Text style={lbl}>Unit / house no. (optional)</Text>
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
                    placeholder="e.g. Jalan Berangan"
                    placeholderTextColor={C.ink3}
                    autoCapitalize="words"
                  />
                  <Text style={lbl}>Postcode</Text>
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
                    autoCapitalize="words"
                  />
                  <ScrollView
                    horizontal={false}
                    showsVerticalScrollIndicator={false}
                    style={{ maxHeight: 108, marginTop: 8 }}
                    contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 4 }}
                  >
                    {stateCities.map((cty) => (
                      <Pressable
                        key={cty}
                        onPress={() => setCity(cty)}
                        accessibilityRole="button"
                        accessibilityLabel={`Select city ${cty}`}
                        style={pill(city === cty)}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '600', color: city === cty ? C.white : C.ink2 }}>{cty}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                  <Text style={lbl}>State</Text>
                  <ScrollView
                    horizontal={false}
                    showsVerticalScrollIndicator={false}
                    style={{ maxHeight: 104 }}
                    contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 4 }}
                  >
                    {MALAYSIAN_STATES.map((s) => (
                      <Pressable
                        key={s.name}
                        onPress={() => { setStateSel(s.name); }}
                        accessibilityRole="button"
                        accessibilityLabel={`Select state ${s.name}`}
                        style={pill(stateSel === s.name)}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '600', color: stateSel === s.name ? C.white : C.ink2 }}>{s.name}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                  <Text style={privacy}>
                    Your full address is private - only you and your professional once the booking is confirmed.
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                    <Btn
                      label="Back"
                      variant="o"
                      disabled={!!busy}
                      onPress={() => { setView('menu'); setErr(null); }}
                      style={{ flex: 1 }}
                    />
                    <Btn
                      label={busy === 'manual' ? 'Checking address...' : 'Save & confirm address'}
                      variant="p"
                      disabled={!!busy}
                      onPress={() => void saveManual()}
                      style={{ flex: 1 }}
                    />
                  </View>
                </>
              )}

              {err ? (
                <View style={errBox}>
                  <Text style={{ color: C.red, fontSize: 12.5, lineHeight: 18 }}>{err}</Text>
                </View>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const backdrop: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
const overlay: ViewStyle = { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(28,24,21,0.45)' };
const sheet: ViewStyle = {
  backgroundColor: C.bg,
  borderTopLeftRadius: R.xl,
  borderTopRightRadius: R.xl,
  borderTopWidth: 1,
  borderColor: C.line,
  padding: 18,
  paddingBottom: 28,
  maxHeight: '90%',
};
const closeBtn: ViewStyle = {
  width: 40,
  height: 40,
  borderRadius: 20,
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: C.white,
  borderWidth: 1,
  borderColor: C.line,
};
const option: ViewStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 11,
  paddingVertical: 12,
  paddingHorizontal: 12,
  borderRadius: R.md,
  backgroundColor: C.white,
  borderWidth: 1,
  borderColor: C.line,
  marginBottom: 8,
};
const optIcon: ViewStyle = { width: 38, height: 38, borderRadius: R.md, alignItems: 'center', justifyContent: 'center' };
const lbl: TextStyle = {
  fontSize: 11,
  fontWeight: '600',
  color: C.ink3,
  textTransform: 'uppercase',
  letterSpacing: 0.7,
  marginBottom: 6,
  marginTop: 10,
};
const inp: TextStyle = {
  borderWidth: 1,
  borderColor: C.line2,
  borderRadius: R.md,
  backgroundColor: C.white,
  paddingVertical: 12,
  paddingHorizontal: 13,
  fontSize: 14,
  color: C.ink,
  minHeight: 46,
};
const privacy: TextStyle = { fontSize: 11, color: C.ink3, lineHeight: 16, marginTop: 10 };
const errBox: ViewStyle = { backgroundColor: C.redBg, borderRadius: R.md, padding: 11, marginTop: 12 };
function pill(on: boolean): ViewStyle {
  return {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: R.pill,
    borderWidth: 1,
    backgroundColor: on ? C.brand : C.white,
    borderColor: on ? C.brand : C.line2,
  };
}

function nearestAreaLabel(lat: number, lng: number): string {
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
