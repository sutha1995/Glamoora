import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../store';
import { C, R, SERIF } from '../theme';

/**
 * One-time onboarding for a brand-new Google account. Google sign-up creates
 * the profile as a customer; here they choose to stay a customer or set up a
 * professional studio (which self-declares the provider role, never admin).
 */
export default function OnboardingScreen() {
  const app = useApp();
  const u = app.user;
  const [mode, setMode] = useState<'choose' | 'provider'>('choose');
  const [biz, setBiz] = useState('');
  const [bio, setBio] = useState('');
  const [phone, setPhone] = useState(u?.phone || '');
  const [cats, setCats] = useState<Record<string, boolean>>({ c1: true });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const areaName = u?.area || 'Bukit Bintang, KL';

  if (!u) return <View style={{ flex: 1, backgroundColor: C.bg }} />;

  const stayCustomer = () => {
    app.finishOAuthOnboarding();
    router.replace('/home');
  };

  const submitProvider = async () => {
    setErr(null);
    if (biz.trim().length < 2) {
      setErr('Please enter your full name, nickname or username.');
      return;
    }
    const chosen = Object.keys(cats).filter((k) => cats[k]);
    if (!chosen.length) {
      setErr('Pick at least one category.');
      return;
    }
    setBusy(true);
    const e = await app.becomeProvider({ biz: biz.trim(), bio, phone, area: areaName, cats: chosen });
    setBusy(false);
    if (e) {
      setErr(e);
      return;
    }
    router.replace('/dashboard');
  };

  if (u.role !== 'customer') {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
        <View style={centerCard}>
          <Text style={headline}>Your account is already set up.</Text>
          <Pressable style={primaryBtn} onPress={() => router.replace('/')}>
            <Text style={primaryText}>Continue</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={{ paddingBottom: 48, width: '100%', maxWidth: 560, alignSelf: 'center' }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={{ paddingHorizontal: 24, paddingTop: 14 }}>
            <Text style={kicker}>Welcome to Glamoora</Text>
            {mode === 'choose' ? (
              <>
                <Text style={headline}>
                  How will you use{'\n'}
                  <Text style={{ fontStyle: 'italic', color: C.brand }}>Glamoora?</Text>
                </Text>
                <Text style={lede}>You can change this later — customers book, professionals offer services.</Text>
              </>
            ) : (
              <>
                <Text style={headline}>
                  Set up your{'\n'}
                  <Text style={{ fontStyle: 'italic', color: C.brand }}>studio.</Text>
                </Text>
                <Text style={lede}>Tell customers who you are. Your verification badge is granted later by the Glamoora team.</Text>
              </>
            )}
          </View>

          <View style={sheet}>
            {err ? <View style={errBox}><Text style={{ color: C.red, fontSize: 13 }}>{err}</Text></View> : null}

            {mode === 'choose' ? (
              <View>
                <RoleBtn
                  icon="search-outline"
                  title="I'm here to book services"
                  sub="Discover verified artists near you"
                  onPress={stayCustomer}
                />
                <RoleBtn
                  icon="storefront-outline"
                  title="I offer beauty services"
                  sub="Set up your studio and take bookings"
                  onPress={() => { setErr(null); setMode('provider'); }}
                />
                <Text style={footNote}>You signed in with Google as {u.email || u.name}.</Text>
              </View>
            ) : (
              <View>
                <Text style={lbl}>Full name, nickname or username</Text>
                <OnboardInput icon="person-outline" value={biz} onChangeText={setBiz} placeholder="e.g. Aina Faridah, Aina or @ainalash" />
                <Text style={lbl}>Bio</Text>
                <OnboardInput
                  icon="sparkles-outline"
                  value={bio}
                  onChangeText={setBio}
                  placeholder="Tell customers about your craft"
                  multiline
                  style={{ minHeight: 76, textAlignVertical: 'top', paddingTop: 12 }}
                />
                <Text style={lbl}>Phone</Text>
                <OnboardInput icon="call-outline" value={phone} onChangeText={setPhone} placeholder="+60 12-000 0000" keyboardType="phone-pad" />
                <Text style={lbl}>Categories you offer</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                  {app.db.categories.map((c) => (
                    <Pressable
                      key={c.id}
                      onPress={() => setCats((s) => ({ ...s, [c.id]: !s[c.id] }))}
                      style={{
                        flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999,
                        borderWidth: 1, backgroundColor: cats[c.id] ? C.brand : C.white,
                        borderColor: cats[c.id] ? C.brand : C.line2,
                      }}
                    >
                      <Ionicons name={c.icon as keyof typeof Ionicons.glyphMap} size={13} color={cats[c.id] ? C.white : C.brand700} />
                      <Text style={{ fontSize: 12, fontWeight: '600', color: cats[c.id] ? C.white : C.ink2 }}>{c.name}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={footNote}>Base area: {areaName}. You can refine your map location and coverage in Studio after setup.</Text>
                <Pressable style={primaryBtn} onPress={submitProvider} disabled={busy}>
                  {busy ? <ActivityIndicator color={C.white} /> : (
                    <>
                      <Text style={primaryText}>Create professional account</Text>
                      <Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} />
                    </>
                  )}
                </Pressable>
                <Pressable onPress={() => { setErr(null); setMode('choose'); }} style={{ marginTop: 14, alignItems: 'center' }}>
                  <Text style={{ fontSize: 12.5, color: C.ink2, fontWeight: '600' }}>Back</Text>
                </Pressable>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function RoleBtn({ icon, title, sub, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [roleBtn, { opacity: pressed ? 0.8 : 1 }]}>
      <View style={roleIcon}><Ionicons name={icon} size={20} color={C.brand700} /></View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '600', fontSize: 14, color: C.ink }}>{title}</Text>
        <Text style={{ fontSize: 12, color: C.ink3, marginTop: 2 }}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={C.ink3} />
    </Pressable>
  );
}

function OnboardInput({ icon, style, ...props }: TextInputProps & { icon: keyof typeof Ionicons.glyphMap }) {
  return <View style={inputWrap}><Ionicons name={icon} size={18} color={C.ink3} /><TextInput {...props} placeholderTextColor={C.ink3} style={[input, style]} /></View>;
}

const kicker: TextStyle = { fontSize: 11, fontWeight: '700', color: C.ink3, textTransform: 'uppercase', letterSpacing: 2 };
const headline: TextStyle = { fontFamily: SERIF, fontSize: 32, lineHeight: 37, color: C.ink, fontWeight: '600', letterSpacing: -0.5, marginTop: 10 };
const lede: TextStyle = { fontSize: 13.5, color: C.ink2, lineHeight: 20, marginTop: 10, maxWidth: 360 };
const lbl: TextStyle = { fontSize: 11, fontWeight: '600', color: C.ink3, textTransform: 'uppercase', letterSpacing: 0.7, marginBottom: 6, marginTop: 13 };
const sheet: ViewStyle = {
  backgroundColor: C.white,
  marginTop: 22, marginHorizontal: 16,
  borderRadius: 24,
  paddingHorizontal: 18, paddingTop: 18, paddingBottom: 22,
  borderWidth: 1, borderColor: C.line,
  boxShadow: '0 1px 2px rgba(28,24,21,0.04), 0 18px 40px -28px rgba(28,24,21,0.28)',
} as any;
const centerCard: ViewStyle = {
  backgroundColor: C.white, margin: 16, borderRadius: 24, padding: 22,
  borderWidth: 1, borderColor: C.line, alignItems: 'stretch',
};
const errBox: ViewStyle = { backgroundColor: C.redBg, borderRadius: R.md, padding: 11, marginBottom: 12 };
const roleBtn: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, marginBottom: 10,
  backgroundColor: C.bg, borderWidth: 1, borderColor: C.line,
};
const roleIcon: ViewStyle = {
  width: 40, height: 40, borderRadius: 12, backgroundColor: C.white,
  borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center',
};
const footNote: TextStyle = { fontSize: 11.5, color: C.ink3, lineHeight: 17, marginTop: 10 };
const inputWrap: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', gap: 10,
  borderWidth: 1, borderColor: C.line2, borderRadius: 14,
  backgroundColor: C.bg, paddingHorizontal: 13, minHeight: 52,
};
const input: TextStyle = { flex: 1, paddingVertical: 13, fontSize: 14.5, color: C.ink };
const primaryBtn: ViewStyle = {
  backgroundColor: C.act, borderRadius: 999, paddingVertical: 15, alignItems: 'center', justifyContent: 'center',
  marginTop: 18, minHeight: 50,
  boxShadow: '0 8px 18px -10px rgba(122,31,66,0.6)',
} as any;
const primaryText: TextStyle = { color: C.white, fontWeight: '600', fontSize: 14, letterSpacing: 0.2 };
const arrow: TextStyle = { position: 'absolute', right: 18 };
