import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type ImageStyle, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../store';
import { C, R, SERIF } from '../theme';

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

  const doLogin = async (em: string, pw: string) => {
    const e = await app.login(em, pw);
    if (e) setErr(e);
    else router.replace('/');
  };
  const doRegister = async () => {
    const e = await app.register({ role: regRole, name, email, phone, pass, biz, bio, area: 'Bukit Bintang, KL', cats: Object.keys(cats).filter((k) => cats[k]) });
    if (e) setErr(e);
    else router.replace('/');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ paddingBottom: 40 , width: '100%', maxWidth: 560, alignSelf: 'center' }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* Editorial hero */}
          <View style={{ paddingHorizontal: 24, paddingTop: 10 }}>
            <Image source={require('../../assets/images/logo-full.png')} resizeMode="cover" accessibilityLabel="Glamoora" style={brandMark} />
            <Text style={kicker}>Beauty, at your door</Text>
            <Text style={headline}>
              Salon luxury,{'\n'}
              <Text style={{ fontStyle: 'italic', color: C.brand }}>at home.</Text>
            </Text>
            <Text style={lede}>Vetted mobile artists for lashes, brows, nails, hair and massage.</Text>
          </View>

          <View style={sheet}>
            <View style={tabBar}>
              {(['login', 'signup'] as const).map((t) => (
                <Pressable key={t} onPress={() => { setTab(t); setErr(null); }} style={[tabButton, tab === t && tabButtonActive]}>
                  <Text style={{ color: tab === t ? C.ink : C.ink2, fontWeight: '600', fontSize: 13 }}>{t === 'login' ? 'Log in' : 'Sign up'}</Text>
                </Pressable>
              ))}
            </View>

            {err ? <View style={{ backgroundColor: C.redBg, borderRadius: R.md, padding: 11, marginBottom: 12 }}><Text style={{ color: C.red, fontSize: 13 }}>{err}</Text></View> : null}

            {tab === 'login' ? (
              <View>
                <Text style={lbl}>Email</Text>
                <AuthInput icon="mail-outline" value={email} onChangeText={setEmail} placeholder="you@email.com" autoCapitalize="none" keyboardType="email-address" />
                <Text style={lbl}>Password</Text>
                <AuthInput icon="lock-closed-outline" value={pass} onChangeText={setPass} placeholder="Enter your password" secureTextEntry />
                <Pressable style={primaryBtn} onPress={() => doLogin(email, pass)}>
                  <Text style={primaryText}>Continue to Glamoora</Text><Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} />
                </Pressable>
                <View style={{ marginTop: 22 }}>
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
                      <Text style={{ color: regRole === r ? C.ink : C.ink2, fontWeight: '600', fontSize: 12.5 }}>{r === 'customer' ? 'I am a customer' : 'I am a professional'}</Text>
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
                <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 12, textAlign: 'center' }}>Hackathon build: payments are mock. No real payment data is collected.</Text>
              </View>
            )}
          </View>

          <Text style={copyright}>
            Glamoora © {new Date().getFullYear()} Astra Martech Lab (TR0336467-X). All rights reserved.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function AuthInput({ icon, style, ...props }: TextInputProps & { icon: keyof typeof Ionicons.glyphMap }) {
  return <View style={inputWrap}><Ionicons name={icon} size={18} color={C.ink3} /><TextInput {...props} placeholderTextColor={C.ink3} style={[input, style]} /></View>;
}

function DemoBtn({ icon, label, sub, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; sub: string; onPress: () => void }) {
  return <Pressable onPress={onPress} style={({ pressed }) => [demoButton, { opacity: pressed ? 0.8 : 1 }]}>
    <View style={demoIcon}><Ionicons name={icon} size={17} color={C.brand700} /></View>
    <Text style={{ flex: 1, fontWeight: '600', fontSize: 13, color: C.ink }}>{label}</Text>
    <Text style={{ fontSize: 11, color: C.ink3 }}>{sub}</Text>
    <Ionicons name="chevron-forward" size={15} color={C.ink3} style={{ marginLeft: 4 }} />
  </Pressable>;
}

// Complete lockup on its own #F9BCDB field, shown as a rounded seal so the
// bottom swirl is never cropped.
const brandMark: ImageStyle = { width: 132, height: 132, borderRadius: 30, alignSelf: 'center' };
const kicker: TextStyle = { fontSize: 11, fontWeight: '700', color: C.ink3, textTransform: 'uppercase', letterSpacing: 2, marginTop: 22 };
const headline: TextStyle = { fontFamily: SERIF, fontSize: 36, lineHeight: 41, color: C.ink, fontWeight: '600', letterSpacing: -0.5, marginTop: 10 };
const lede: TextStyle = { fontSize: 13.5, color: C.ink2, lineHeight: 20, marginTop: 10, maxWidth: 320 };
const lbl: TextStyle = { fontSize: 11, fontWeight: '600', color: C.ink3, textTransform: 'uppercase', letterSpacing: 0.7, marginBottom: 6, marginTop: 13 };
// White form sheet on ivory — flat, calm, one hairline.
const sheet: ViewStyle = {
  backgroundColor: C.white,
  marginTop: 22, marginHorizontal: 16,
  borderRadius: 24,
  paddingHorizontal: 18, paddingTop: 18, paddingBottom: 22,
  borderWidth: 1, borderColor: C.line,
  boxShadow: '0 1px 2px rgba(28,24,21,0.04), 0 18px 40px -28px rgba(28,24,21,0.28)',
} as any;
const copyright: TextStyle = { fontSize: 10.5, color: C.ink3, textAlign: 'center', marginTop: 22, letterSpacing: 0.2, paddingHorizontal: 24 };
const tabBar: ViewStyle = { flexDirection: 'row', backgroundColor: '#EDE7DC', borderRadius: 14, padding: 4, gap: 4, marginBottom: 16 };
const tabButton: ViewStyle = { flex: 1, paddingVertical: 10, borderRadius: R.sm, alignItems: 'center' };
const tabButtonActive: ViewStyle = {
  backgroundColor: C.white,
  boxShadow: '0 1px 2px rgba(28,24,21,0.10)',
} as any;
const inputWrap: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', gap: 10,
  borderWidth: 1, borderColor: C.line2,
  borderRadius: 14,
  backgroundColor: C.bg,
  paddingHorizontal: 13, minHeight: 52,
};
const input: TextStyle = { flex: 1, paddingVertical: 13, fontSize: 14.5, color: C.ink };
const primaryBtn: ViewStyle = {
  backgroundColor: C.act,
  borderRadius: 999, paddingVertical: 15, alignItems: 'center', justifyContent: 'center', marginTop: 18,
  boxShadow: '0 8px 18px -10px rgba(122,31,66,0.6)',
} as any;
const primaryText: TextStyle = { color: C.white, fontWeight: '600', fontSize: 14, letterSpacing: 0.2 };
const arrow: TextStyle = { position: 'absolute', right: 18 };
const demoHeading: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 };
const demoLine: ViewStyle = { height: 1, backgroundColor: C.line, flex: 1 };
const demoLabel: TextStyle = { textAlign: 'center', fontSize: 10, color: C.ink3, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' };
const demoButton: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, borderRadius: 14, marginBottom: 8,
  backgroundColor: C.bg,
  borderWidth: 1, borderColor: C.line,
};
const demoIcon: ViewStyle = {
  width: 32, height: 32, borderRadius: 10,
  backgroundColor: C.white,
  borderWidth: 1, borderColor: C.line,
  alignItems: 'center', justifyContent: 'center',
};
