import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { repo } from '../db';
import { trackingOpensAt, trackingPhase } from '../domain/tracking';
import { useApp } from '../store';
import { C, R } from '../theme';
import type { Booking } from '../types';
import { fmtTimeMYT, timeAgo } from '../utils';
import { Btn } from './ui';

const PUSH_INTERVAL_MS = 30_000;
const HINT_WINDOW_MS = 24 * 60 * 60 * 1000;

export function ProviderLiveShare({ booking }: { booking: Booking }) {
  const app = useApp();
  const bump = app.bump;
  const initial = repo.visitLocation(booking.id);
  const [sharing, setSharing] = useState(!!initial);
  const [lastAt, setLastAt] = useState<number | null>(initial?.updatedAt ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);

  const phase = trackingPhase(booking, now);
  const active = sharing && phase === 'open';

  useEffect(() => {
    if (!sharing || phase !== 'open') return;
    let cancelled = false;
    const push = async () => {
      try {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (cancelled) return;
        const r = await repo.shareVisitLocation(booking.id, pos.coords.latitude, pos.coords.longitude);
        if (cancelled) return;
        if (r.err) {
          setErr(r.err);
        } else {
          setErr(null);
          setLastAt(r.value?.updatedAt ?? Date.now());
        }
      } catch {
        if (!cancelled) setErr('Could not update your location. Keep the app open and try again.');
      }
    };
    const timer = setInterval(() => {
      void push();
    }, PUSH_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
      void repo.stopVisitLocation(booking.id);
    };
  }, [sharing, phase, booking.id]);

  const start = async () => {
    setErr(null);
    setBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setErr('Location permission is off — enable it to share live location.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const r = await repo.shareVisitLocation(booking.id, pos.coords.latitude, pos.coords.longitude);
      if (r.err) {
        setErr(r.err);
        return;
      }
      setSharing(true);
      setLastAt(r.value?.updatedAt ?? Date.now());
      bump();
    } catch {
      setErr('Could not read your location. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    setErr(null);
    setSharing(false);
    setLastAt(null);
    const r = await repo.stopVisitLocation(booking.id);
    if (r.err) setErr(r.err);
    setBusy(false);
    bump();
  };

  if (phase === 'closed') return null;

  if (phase === 'waiting') {
    if (!booking.start) return null;
    const opensAt = trackingOpensAt(booking.date, booking.start);
    if (opensAt - now > HINT_WINDOW_MS) return null;
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line }}>
        <Ionicons name="time-outline" size={13} color={C.ink3} />
        <Text style={{ flex: 1, fontSize: 11, color: C.ink3, lineHeight: 16 }}>
          Live location sharing opens at {fmtTimeMYT(opensAt)} MYT, one hour before the visit.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ paddingHorizontal: 12, paddingVertical: 10, backgroundColor: C.brand50, borderTopWidth: 1, borderTopColor: C.line, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <View style={{ width: 32, height: 32, borderRadius: R.md, backgroundColor: active ? C.greenBg : C.white, borderWidth: 1, borderColor: active ? C.green : C.line, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={active ? 'radio-button-on' : 'location-outline'} size={16} color={active ? C.green : C.brand700} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 12.5, fontWeight: '700', color: C.ink }}>
            {active ? 'Sharing live location' : 'Share live location'}
          </Text>
          <Text style={{ fontSize: 11, color: C.ink2, lineHeight: 15, marginTop: 1 }}>
            {active
              ? `Customer sees your approximate position (~110 m)${lastAt ? ' · updated ' + timeAgo(lastAt) : ''}.`
              : 'Let your customer follow your approximate position on a map until the visit ends.'}
          </Text>
        </View>
        <Btn
          label={active ? 'Stop' : 'Share'}
          variant={active ? 'd' : 'p'}
          size="xs"
          disabled={busy}
          icon={active ? 'stop-circle-outline' : 'location-outline'}
          onPress={() => {
            if (active) void stop();
            else void start();
          }}
          style={{ minHeight: 44, minWidth: 78 }}
        />
      </View>
      <Text style={{ fontSize: 10.5, color: C.ink3, lineHeight: 15 }}>
        {active
          ? 'Stops automatically when this screen closes. Only approximate coordinates are shared.'
          : 'Sharing is optional. Only your approximate position (~110 m) is shared, never your exact doorstep.'}
      </Text>
      {err ? <Text style={{ fontSize: 11, color: C.red }}>{err}</Text> : null}
    </View>
  );
}
