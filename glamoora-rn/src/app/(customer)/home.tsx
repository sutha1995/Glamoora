import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, Image } from 'react-native';
import { ProviderCard } from '../../components/cards';
import { TopBar } from '../../components/topbar';
import { LocationSheet } from '../../components/locationsheet';
import { HScroll, SectionTitle } from '../../components/ui';
import { lastViewed, topCategories } from '../../ai/recommend';
import { useApp } from '../../store';
import { C, GLASS, GRADS, R, SERIF } from '../../theme';
import { haversine } from '../../utils';

const TRUST = [
  { icon: 'shield-checkmark-outline', label: 'Vetted pros' },
  { icon: 'id-card-outline', label: 'Background checked' },
  { icon: 'medkit-outline', label: 'Sterile kit' },
] as const;

/* Branded "On Wheels" category art (from the Glamoora brand kit). */
const CAT_IMG: Record<string, number> = {
  c1: require('../../../assets/images/categories/lash.png'),
  c2: require('../../../assets/images/categories/brows.png'),
  c3: require('../../../assets/images/categories/massage.png'),
  c4: require('../../../assets/images/categories/nails.png'),
  c5: require('../../../assets/images/categories/saree.png'),
  c6: require('../../../assets/images/categories/wax.png'),
  c7: require('../../../assets/images/categories/hair.png'),
};

export default function HomeScreen() {
  const app = useApp();
  const [q, setQ] = useState('');
  const [locOpen, setLocOpen] = useState(false);
  const u = app.user;
  const appVersion = app.version;

  /** "Nearby" means nearby: pure distance, no reputation mixed in. */
  const visibleProfiles = useMemo(
    () =>
      !u
        ? []
        : app.db.profiles
        .filter((p) => p.verification !== 'suspended')
        .map((p) => ({ p, dist: haversine(u.lat, u.lng, p.lat, p.lng) }))
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 6),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app.db, u, appVersion]
  );

  /** One-tap return to the last studio browsed but not booked. */
  const resume = useMemo(() => (u ? lastViewed(app.db, u) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app.db, u, appVersion]);

  /** Categories this customer engages with most, shown first. */
  const myCats = useMemo(() => (u ? topCategories(app.db, u, 3).map((c) => c.id) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app.db, u, appVersion]);

  const go = () => {
    if (q.trim()) app.track('search', { q: q.trim(), from: 'home' });
    router.push({ pathname: '/discover', params: { q } });
  };

  // Logged out (or session still resolving): the root guard is redirecting.
  if (!u) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar brand right={<LocationPill onPress={() => setLocOpen(true)} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 110 , width: '100%', maxWidth: 560, alignSelf: 'center' }} showsVerticalScrollIndicator={false}>
        <LinearGradient
          colors={GRADS.gBlush}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.4, y: 1 }}
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 310 }}
        />
        {/* Editorial greeting */}
        <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 1.6, textTransform: 'uppercase', color: C.ink3 }}>
          Selamat datang{u.name ? `, ${u.name.split(' ')[0]}` : ''}
        </Text>
        <Text style={{ fontFamily: SERIF, fontSize: 29, lineHeight: 34, color: C.ink, letterSpacing: -0.5, marginTop: 6 }}>
          What shall we bring{'\n'}to <Text style={{ fontStyle: 'italic', color: C.brand }}>your door?</Text>
        </Text>

        {/* Search */}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 18 }}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: C.white, borderWidth: 1, borderColor: C.line2, borderRadius: 999, paddingLeft: 16, height: 52 }}>
            <Ionicons name="search" size={17} color={C.ink3} />
            <TextInput
              style={{ flex: 1, paddingHorizontal: 10, fontSize: 14, color: C.ink }}
              placeholder="Search services, artists, categories…"
              placeholderTextColor={C.ink3}
              value={q}
              onChangeText={setQ}
              returnKeyType="search"
              onSubmitEditing={go}
            />
          </View>
          <Pressable
            onPress={go}
            accessibilityRole="button"
            accessibilityLabel="Search"
            style={({ pressed }) => ({
              borderRadius: 999, width: 52, height: 52,
              alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
              opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.95 : 1 }],
              boxShadow: GLASS.ctaShadow,
            })}
          >
            <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <Ionicons name="arrow-forward" size={19} color={C.white} />
          </Pressable>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
          {TRUST.map((t) => (
            <View key={t.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name={t.icon} size={12} color={C.rose} />
              <Text style={{ fontSize: 11, fontWeight: '600', color: C.ink2 }}>{t.label}</Text>
            </View>
          ))}
        </View>

        {resume ? (
          <Pressable
            onPress={() => router.push({ pathname: '/provider/[id]', params: { id: resume.id } })}
            style={({ pressed }) => ({ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 12, opacity: pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.99 : 1 }], boxShadow: GLASS.cardShadow })}
            accessibilityRole="button"
            accessibilityLabel="Continue where you left off"
          >
            <View style={{ width: 34, height: 34, borderRadius: R.sm, backgroundColor: C.blushSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="time-outline" size={17} color={C.brand700} />
            </View>
            <Text style={{ flex: 1, fontSize: 12.5, color: C.ink2 }} numberOfLines={1}>
              <Text style={{ fontWeight: '700', color: C.ink }}>Pick up where you left off · </Text>
              {resume.displayName}
            </Text>
            <Ionicons name="chevron-forward" size={15} color={C.ink3} />
          </Pressable>
        ) : null}

        <View style={{ marginTop: 26 }}>
          <SectionTitle title="Nearby professionals" action="See all" onAction={() => router.push('/discover')} accent />
          <HScroll>
            {visibleProfiles.map((x) => (
              <ProviderCard key={x.p.id} pid={x.p.id} />
            ))}
          </HScroll>
        </View>

        <View style={{ marginTop: 28 }}>
          <SectionTitle title="Services on wheels" action="See all" onAction={() => router.push('/discover')} accent />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {app.db.categories
              .filter((c) => c.active)
              .slice()
              .sort((a, b) => {
                const ia = myCats.indexOf(a.id);
                const ib = myCats.indexOf(b.id);
                return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
              })
              .map((c) => {
                const count = app.db.profiles.filter((p) => p.verification !== 'suspended' && p.categoryIds.includes(c.id)).length;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => { app.track('category_view', { cat: c.id, name: c.name }); router.push({ pathname: '/discover', params: { cat: c.id } }); }}
                    accessibilityRole="button"
                    accessibilityLabel={`${c.name}, ${count} professionals`}
                    style={({ pressed }) => ({ width: '23.2%', alignItems: 'center', opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}
                  >
                    <View style={{ width: '100%', aspectRatio: 1, borderRadius: 18, overflow: 'hidden', backgroundColor: C.blushSoft, borderWidth: 1, borderColor: C.brand50, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 14px -10px rgba(122,31,66,0.4)' }}>
                      {CAT_IMG[c.id] ? (
                        <Image source={CAT_IMG[c.id]} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                      ) : (
                        <Ionicons name={c.icon as keyof typeof Ionicons.glyphMap} size={26} color={C.brand700} />
                      )}
                    </View>
                    <Text style={{ marginTop: 8, fontSize: 11.5, color: C.ink, fontWeight: '600', textAlign: 'center', lineHeight: 15 }} numberOfLines={2}>{c.name}</Text>
                    <Text style={{ fontSize: 10, color: C.ink3, marginTop: 1 }}>{count} pros</Text>
                  </Pressable>
                );
              })}
          </View>
        </View>
      </ScrollView>

      {locOpen ? <LocationSheet onClose={() => setLocOpen(false)} /> : null}
    </View>
  );
}

function LocationPill({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.white, borderWidth: 1, borderColor: C.line2, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8, opacity: pressed ? 0.8 : 1 })}
    >
      <Ionicons name="location" size={14} color={C.brand700} />
      <Text style={{ fontSize: 12, fontWeight: '600', color: C.ink }}>{useAppName()}</Text>
    </Pressable>
  );
}
function useAppName() {
  const app = useApp();
  return app.user ? app.user.area.split(',')[0] : '';
}
