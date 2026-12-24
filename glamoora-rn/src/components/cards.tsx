import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { activeServicesOf, catOf, isFav, me, minPrice, profileOf, serviceOf, toggleFavourite } from '../db/core';
import { C, GRADS, R, SERIF } from '../theme';
import { publicProviderLocation } from '../provideraddress';
import { fmtRM, haversine } from '../utils';
import { useApp } from '../store';
import { Avatar, Btn, Card, Chip, Row, Stars } from './ui';

export const distTo = (p: { lat: number; lng: number }) => {
  const u = me();
  return u ? haversine(u.lat, u.lng, p.lat, p.lng) : 0;
};

const LOC_LABEL: Record<string, { icon: keyof typeof Ionicons.glyphMap; label: string }> = {
  provider: { icon: 'business', label: 'At studio' },
  customer: { icon: 'home', label: 'At your place' },
  both: { icon: 'swap-horizontal', label: 'Studio or your place' },
};
export function LocBadge({ t }: { t: string }) {
  const l = LOC_LABEL[t] || LOC_LABEL.provider;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.blushSoft, paddingHorizontal: 8, paddingVertical: 2.5, borderRadius: R.pill, marginTop: 4, alignSelf: 'flex-start' }}>
      <Ionicons name={l.icon} size={11} color={C.brand700} />
      <Text style={{ fontSize: 10.5, fontWeight: '600', color: C.ink2 }}>{l.label}</Text>
    </View>
  );
}

export function VerifiedTick() {
  return <Ionicons name="shield-checkmark" size={14} color={C.green} style={{ marginLeft: 4 }} />;
}

export function ProviderCard({ pid }: { pid: string }) {
  const app = useApp();
  const p = profileOf(pid);
  if (!p) return null;
  const u = me();
  const dist = distTo(p);
  const svcs = activeServicesOf(pid);
  const cats = p.categoryIds.map((id) => catOf(id)).filter(Boolean).slice(0, 2);
  const fav = u && u.role === 'customer' && isFav(u.id, pid);
  const onFav = () => {
    if (u?.role !== 'customer') return;
    toggleFavourite(u.id, pid);
    app.bump();
  };
  return (
    <Card
      style={{ width: 258 }}
      onPress={() => router.push({ pathname: '/provider/[id]', params: { id: pid } })}
    >
      <Row style={{ gap: 11 }}>
        <View style={{ padding: 2, borderRadius: R.pill, backgroundColor: C.blushSoft, borderWidth: 1, borderColor: C.white, boxShadow: '0 2px 6px -2px rgba(122,31,66,0.25)' }}>
          <Avatar name={p.displayName} size={48} uri={p.photo || undefined} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ fontFamily: SERIF, fontSize: 16, color: C.ink, letterSpacing: -0.2 }} numberOfLines={1}>{p.displayName}</Text>
            {p.verification === 'verified' && <VerifiedTick />}
          </View>
          <Row style={{ gap: 5, marginTop: 3 }}>
            <Stars n={Math.round(p.avg)} size={11} />
            <Text style={{ color: C.ink, fontWeight: '700', fontSize: 12 }}>{p.avg.toFixed(1)}</Text>
            <Text style={{ color: C.ink3, fontSize: 11 }}>({p.reviewCount})</Text>
          </Row>
        </View>
        <Pressable
          onPress={onFav}
          accessibilityRole="button"
          accessibilityLabel={fav ? `Remove ${p.displayName} from favourites` : `Save ${p.displayName} to favourites`}
          style={({ pressed }) => ({
            width: 36, height: 36, borderRadius: R.pill, borderWidth: 1,
            borderColor: fav ? C.blush : C.line, backgroundColor: fav ? C.blushSoft : C.white,
            alignItems: 'center', justifyContent: 'center',
            opacity: pressed ? 0.75 : 1, transform: [{ scale: pressed ? 0.92 : 1 }],
          })}
        >
          <Ionicons name={fav ? 'heart' : 'heart-outline'} size={17} color={fav ? C.rose : C.ink3} />
        </Pressable>
      </Row>
      <Row style={{ gap: 5, marginTop: 10 }}>
        <Ionicons name="location-outline" size={13} color={C.ink3} />
        <Text style={{ color: C.ink3, fontSize: 12 }}>
          {dist.toFixed(1)} km · {publicProviderLocation(p.addr)}
        </Text>
      </Row>
      <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap', marginTop: 8 }}>
        {cats.map((c) => (
          <Chip key={c!.id} mono>{c!.name}</Chip>
        ))}
      </View>
      <Row style={{ gap: 5, marginTop: 8 }}>
        <Ionicons name="shield-checkmark-outline" size={12} color={C.green} />
        <Text style={{ fontSize: 10.5, color: C.ink3, fontWeight: '600' }}>Mobile kit sanitized</Text>
      </Row>
      <View style={{ height: 1, backgroundColor: C.line, marginVertical: 12 }} />
      <Row style={{ justifyContent: 'space-between' }}>
        <View>
          <Text style={{ fontSize: 10.5, color: C.ink3, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 }}>From</Text>
          <Text style={{ fontWeight: '700', color: C.ink, fontSize: 15 }}>{svcs.length ? fmtRM(minPrice(pid)) : '—'}</Text>
        </View>
        <Btn label="View" size="sm" variant="p" onPress={() => router.push({ pathname: '/provider/[id]', params: { id: pid } })} />
      </Row>
    </Card>
  );
}

export function ServiceRow({ providerId, serviceId, bookable = true }: { providerId: string; serviceId: string; bookable?: boolean }) {
  const s = serviceOf(serviceId);
  if (!s) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <View style={{ width: 52, height: 52, borderRadius: R.md, overflow: 'hidden', backgroundColor: C.blushSoft, borderWidth: 1, borderColor: C.brand50, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {s.photo ? (
          <Image source={{ uri: s.photo }} style={{ width: '100%', height: '100%' }} />
        ) : (
          <Ionicons name="pricetag-outline" size={22} color={C.brand700} />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: SERIF, fontSize: 16, color: C.ink, letterSpacing: -0.2 }}>{s.name}</Text>
        <Text style={{ fontSize: 12, color: C.ink3, marginTop: 3, lineHeight: 17 }} numberOfLines={2}>{s.desc}</Text>
        <LocBadge t={s.locationType} />
      </View>
      <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
        <Text style={{ fontSize: 15, color: C.ink, fontWeight: '700' }}>{fmtRM(s.price)}</Text>
        <Text style={{ fontSize: 11, color: C.ink3 }}>{s.duration} min</Text>
        {bookable && (
          <Btn
            label="Book"
            size="xs"
            variant="p"
            style={{ marginTop: 8 }}
            onPress={() => router.push({ pathname: '/book/[id]', params: { id: providerId, svc: serviceId } })}
          />
        )}
      </View>
    </View>
  );
}

const ART_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  lash: 'eye-outline',
  brow: 'brush-outline',
  massage: 'leaf-outline',
  nail: 'color-palette-outline',
  saree: 'ribbon-outline',
  wax: 'water-outline',
  hair: 'cut-outline',
  spark: 'sparkles-outline',
};
export function PortfolioTile({ item, onPress }: { item: { grad: string; art: string; caption: string; photo?: string }; onPress?: () => void }) {
  const captionBar = item.caption ? (
    <View style={{ position: 'absolute', left: 8, right: 8, bottom: 8, backgroundColor: 'rgba(28,24,21,0.5)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
      <Text style={{ color: C.white, fontSize: 10.5, fontWeight: '600', textAlign: 'center' }} numberOfLines={1}>
        {item.caption}
      </Text>
    </View>
  ) : null;
  if (item.photo) {
    return (
      <Pressable onPress={onPress}>
        <View style={{ width: '100%', aspectRatio: 4 / 4.6, borderRadius: R.lg, overflow: 'hidden', backgroundColor: C.brand50 }}>
          <Image source={{ uri: item.photo }} style={{ width: '100%', height: '100%' }} />
          {captionBar}
        </View>
      </Pressable>
    );
  }
  const [c1, c2] = GRADS[item.grad] || GRADS.g1;
  return (
    <Pressable onPress={onPress}>
      <LinearGradient
        colors={[c1, c2]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1.2 }}
        style={{ width: '100%', aspectRatio: 4 / 4.6, borderRadius: R.lg, overflow: 'hidden', justifyContent: 'center', alignItems: 'center' }}
      >
        <Ionicons name={ART_ICON[item.art] || 'sparkles-outline'} size={50} color="rgba(255,255,255,0.9)" />
        {captionBar}
      </LinearGradient>
    </Pressable>
  );
}

export function PGrid({ items, onItem }: { items: { grad: string; art: string; caption: string; photo?: string }[]; onItem?: (i: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 0 }}>
      {items.map((it, i) => (
        <View key={i} style={{ width: '48.5%', marginBottom: 10 }}>
          <PortfolioTile item={it} onPress={onItem ? () => onItem(i) : undefined} />
        </View>
      ))}
    </View>
  );
}
