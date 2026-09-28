import { Ionicons } from '@expo/vector-icons';
import { GlassView } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../store';
import { C, GLASS } from '../theme';

export default function AuthScreen() {
  const app = useApp();
  const [tab, setTab] = useState<'login' | 'signup'>('login');
  const [regRole, setRegRole] = useState<'customer' | 'provider'>('customer');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [biz, setBiz] = useState('');
  const [bio, setBio] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [cats, setCats] = useState<Record<string, boolean>>({ c1: true });

  const doLogin = (em: string, pw: string) => {
    const e = app.login(em, pw);
    if (e) setErr(e);
    else router.replace('/');
  };
  const doRegister = () => {
    const e = app.register({ role: regRole, name, email, phone, pass, biz, bio, area: 'Bukit Bintang, KL', cats: Object.keys(cats).filter((k) => cats[k]) });
    if (e) setErr(e);
    else router.replace('/');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ paddingBottom: 48 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <LinearGradient colors={[C.plum, C.brand700, C.brand600]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={hero}>
            <View style={heroGlowOne} />
            <View style={heroGlowTwo} />
            <View style={heroGlowThree} />
            <View style={logoFrame}>
              <Image source={require('../../assets/images/logo-full.png')} resizeMode="contain" style={{ width: 220, height: 154 }} />
            </View>
            {Platform.OS === 'ios' || Platform.OS === 'android' ? (
              <GlassView
                glassEffectStyle="regular"
                tintColor={GLASS.heroPanel}
                colorScheme="light"
                style={[taglinePill, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}
              >
                <Ionicons name="sparkles" size={13} color={C.goldBg} />
                <Text style={tagline}>Discover. Book. Glow.</Text>
              </GlassView>
            ) : (
              <View style={taglinePill}>
                <Ionicons name="sparkles" size={13} color={C.goldBg} />
                <Text style={tagline}>Discover. Book. Glow.</Text>
              </View>
            )}
          </LinearGradient>

          <View style={sheet}>
            <View style={{ alignItems: 'center', marginBottom: 18 }}>
              <Text style={sheetTitle}>{tab === 'login' ? 'Welcome back' : 'Start your glow story'}</Text>
              <Text style={sheetSubtitle}>{tab === 'login' ? 'Your next beauty appointment is a few taps away.' : 'Join Glamoora to discover, book, and grow.'}</Text>
            </View>

            <View style={tabBar}>
              {(['login', 'signup'] as const).map((t) => (
                <Pressable key={t} onPress={() => { setTab(t); setErr(null); }} style={[tabButton, tab === t && tabButtonActive]}>
                  <Text style={{ color: tab === t ? C.plum : C.ink2, fontWeight: '700', fontSize: 13 }}>{t === 'login' ? 'Log in' : 'Sign up'}</Text>
                </Pressable>
              ))}
            </View>

            {err ? <View style={{ backgroundColor: C.redBg, borderRadius: 12, padding: 11, marginBottom: 12 }}><Text style={{ color: C.red, fontSize: 13 }}>{err}</Text></View> : null}

            {tab === 'login' ? (
              <View>
                <Text style={lbl}>Email</Text>
                <AuthInput icon="mail-outline" value={email} onChangeText={setEmail} placeholder="you@email.com" autoCapitalize="none" keyboardType="email-address" />
                <Text style={lbl}>Password</Text>
                <AuthInput icon="lock-closed-outline" value={pass} onChangeText={setPass} placeholder="Enter your password" secureTextEntry />
                <Pressable style={primaryBtn} onPress={() => doLogin(email, pass)}>
                  <Text style={primaryText}>Continue to Glamoora</Text><Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} />
                </Pressable>
                <View style={{ marginTop: 20 }}>
                  <View style={demoHeading}><View style={demoLine} /><Text style={demoLabel}>Explore the demo</Text><View style={demoLine} /></View>
                  <DemoBtn icon="person-outline" label="Maya Wong — Customer" sub="maya@glamoora.my" onPress={() => doLogin('maya@glamoora.my', 'demo123')} />
                  <DemoBtn icon="brush-outline" label="Aina Faridah — Provider" sub="aina@glamoora.my" onPress={() => doLogin('aina@glamoora.my', 'demo123')} />
                  <DemoBtn icon="shield-checkmark-outline" label="Glamoora Admin" sub="admin@glamoora.my" onPress={() => doLogin('admin@glamoora.my', 'demo123')} />
                </View>
              </View>
            ) : (
              <View>
                <View style={[tabBar, { marginBottom: 2 }]}>
                  {(['customer', 'provider'] as const).map((r) => (
                    <Pressable key={r} onPress={() => setRegRole(r)} style={[tabButton, regRole === r && tabButtonActive]}>
                      <Text style={{ color: regRole === r ? C.plum : C.ink2, fontWeight: '700', fontSize: 12.5 }}>{r === 'customer' ? 'I am a customer' : 'I am a professional'}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={lbl}>Name</Text><AuthInput icon="person-outline" value={name} onChangeText={setName} placeholder="Your full name" />
                <Text style={lbl}>Email</Text><AuthInput icon="mail-outline" value={email} onChangeText={setEmail} placeholder="you@email.com" autoCapitalize="none" keyboardType="email-address" />
                <Text style={lbl}>Phone</Text><AuthInput icon="call-outline" value={phone} onChangeText={setPhone} placeholder="+60 12-000 0000" keyboardType="phone-pad" />
                <Text style={lbl}>Password</Text><AuthInput icon="lock-closed-outline" value={pass} onChangeText={setPass} placeholder="At least 6 characters" secureTextEntry />
                {regRole === 'provider' ? (
                  <View>
                    <Text style={lbl}>Business / display name</Text><AuthInput icon="storefront-outline" value={biz} onChangeText={setBiz} placeholder="e.g. Aina Lash Studio" />
                    <Text style={lbl}>Bio</Text><AuthInput icon="sparkles-outline" value={bio} onChangeText={setBio} placeholder="Tell customers about your craft" multiline style={{ minHeight: 76, textAlignVertical: 'top', paddingTop: 12 }} />
                    <Text style={lbl}>Categories you offer</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                      {app.db.categories.map((c) => (
                        <Pressable key={c.id} onPress={() => setCats((s) => ({ ...s, [c.id]: !s[c.id] }))} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, borderWidth: 1, backgroundColor: cats[c.id] ? C.brand : C.white, borderColor: cats[c.id] ? C.brand : C.line2 }}>
                          <Ionicons name={c.icon as keyof typeof Ionicons.glyphMap} size={13} color={cats[c.id] ? C.white : C.brand700} />
                          <Text style={{ fontSize: 12, fontWeight: '600', color: cats[c.id] ? C.white : C.ink2 }}>{c.name}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}
                <Pressable style={primaryBtn} onPress={doRegister}>
                  <Text style={primaryText}>{regRole === 'provider' ? 'Create professional account' : 'Create account'}</Text><Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} />
                </Pressable>
                <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 11, textAlign: 'center' }}>Hackathon build: payments are mock. No real payment data is collected.</Text>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function AuthInput({ icon, style, ...props }: TextInputProps & { icon: keyof typeof Ionicons.glyphMap }) {
  return <View style={inputWrap}><Ionicons name={icon} size={18} color={C.brand700} /><TextInput {...props} placeholderTextColor={C.ink3} style={[input, style]} /></View>;
}

function DemoBtn({ icon, label, sub, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; sub: string; onPress: () => void }) {
  return <Pressable onPress={onPress} style={({ pressed }) => [demoButton, { opacity: pressed ? 0.8 : 1 }]}>
    <View style={demoIcon}><Ionicons name={icon} size={17} color={C.plum} /></View><Text style={{ flex: 1, fontWeight: '700', fontSize: 13, color: C.plum }}>{label}</Text><Text style={{ fontSize: 11, color: C.ink3 }}>{sub}</Text>
  </Pressable>;
}

const lbl: TextStyle = { fontSize: 11, fontWeight: '800', color: C.ink2, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 6, marginTop: 13 };
const hero: ViewStyle = { minHeight: 290, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingTop: 16, paddingBottom: 30 };
// Larger, richer glow orbs for the warm-glass hero
const heroGlowOne: ViewStyle = { position: 'absolute', width: 280, height: 280, borderRadius: 140, backgroundColor: 'rgba(255,255,255,0.11)', top: -130, left: -110 };
const heroGlowTwo: ViewStyle = { position: 'absolute', width: 220, height: 220, borderRadius: 110, backgroundColor: 'rgba(255,211,220,0.15)', bottom: -120, right: -50 };
// Third orb — subtle warm rose at bottom-left for depth
const heroGlowThree: ViewStyle = { position: 'absolute', width: 160, height: 160, borderRadius: 80, backgroundColor: 'rgba(200,154,165,0.12)', bottom: 10, left: -60 };
const logoFrame: ViewStyle = { width: 236, height: 166, alignItems: 'center', justifyContent: 'center' };
// Glass tagline pill — luminous border, strong blur background
const taglinePill: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', gap: 6,
  backgroundColor: GLASS.heroPanel,
  borderWidth: 1, borderColor: GLASS.heroPanelBorder,
  borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, marginTop: 4,
  boxShadow: '0 2px 12px rgba(255,255,255,0.10)',
} as any;
const tagline: TextStyle = { color: C.white, fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase', fontWeight: '800' };
// Glass-surfaced form sheet — elevated inner highlight
const sheet: ViewStyle = {
  backgroundColor: GLASS.cardBg,
  marginTop: -24,
  borderTopLeftRadius: 32, borderTopRightRadius: 32,
  paddingHorizontal: 20, paddingTop: 26, minHeight: 440,
  borderWidth: 1, borderColor: GLASS.cardBorder,
  boxShadow: '0 -2px 0 rgba(255,255,255,0.72) inset, 0 -12px 32px rgba(168,113,130,0.12)',
} as any;
const sheetTitle: TextStyle = { fontSize: 25, fontWeight: '700', color: C.plum, fontFamily: 'serif' };
const sheetSubtitle: TextStyle = { fontSize: 12.5, color: C.ink3, textAlign: 'center', marginTop: 5 };
const tabBar: ViewStyle = { flexDirection: 'row', backgroundColor: C.brand100, borderRadius: 14, padding: 4, gap: 4, marginBottom: 16 };
const tabButton: ViewStyle = { flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: 'center' };
const tabButtonActive: ViewStyle = {
  backgroundColor: 'rgba(255,255,255,0.92)',
  boxShadow: '0 2px 0 rgba(255,255,255,0.90) inset, 0 3px 8px rgba(74,50,56,0.12)',
} as any;
// Glass-style input wrap: translucent with luminous border
const inputWrap: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', gap: 10,
  borderWidth: 1.5, borderColor: GLASS.cardBorder,
  borderRadius: 14,
  backgroundColor: 'rgba(255,255,255,0.86)',
  paddingHorizontal: 13, minHeight: 48,
  boxShadow: '0 1px 0 rgba(255,255,255,0.90) inset',
} as any;
const input: TextStyle = { flex: 1, paddingVertical: 12, fontSize: 14.5, color: C.ink };
// Primary CTA — deep plum with warm glow shadow
const primaryBtn: ViewStyle = {
  backgroundColor: C.plum,
  borderRadius: 14, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', marginTop: 18,
  boxShadow: '0 1px 0 rgba(255,255,255,0.18) inset, 0 8px 22px rgba(74,50,56,0.28)',
} as any;
const primaryText: TextStyle = { color: C.white, fontWeight: '800', fontSize: 14 };
const arrow: TextStyle = { position: 'absolute', right: 16 };
const demoHeading: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 11 };
const demoLine: ViewStyle = { height: 1, backgroundColor: C.line2, flex: 1 };
const demoLabel: TextStyle = { textAlign: 'center', fontSize: 10, color: C.ink3, fontWeight: '800', letterSpacing: 0.9, textTransform: 'uppercase' };
// Glass demo button: frosted blush chip
const demoButton: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, marginBottom: 8,
  backgroundColor: GLASS.chipBg,
  borderWidth: 1, borderColor: GLASS.cardBorder,
  boxShadow: '0 1px 0 rgba(255,255,255,0.80) inset',
} as any;
const demoIcon: ViewStyle = {
  width: 32, height: 32, borderRadius: 10,
  backgroundColor: 'rgba(255,255,255,0.88)',
  alignItems: 'center', justifyContent: 'center',
};
