import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ImageStyle, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../store';
import { C, GLASS, GRADS, R, SERIF } from '../theme';

type AuthMode = 'login' | 'signup' | 'forgot' | 'reset';

export default function AuthScreen() {
  const app = useApp();
  const { ready, preparePasswordReset, requestPasswordReset, updatePassword } = app;
  const params = useLocalSearchParams() as { reset?: string; code?: string; type?: string };
  const recoveryRequested = params.reset === '1' || params.type === 'recovery' || typeof params.code === 'string';
  const recoveryCode = typeof params.code === 'string' ? params.code : undefined;

  const [tab, setTab] = useState<AuthMode>(() => (recoveryRequested ? 'reset' : 'login'));
  const [regRole, setRegRole] = useState<'customer' | 'provider'>('customer');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [biz, setBiz] = useState('');
  const [bio, setBio] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [cats, setCats] = useState<Record<string, boolean>>({ c1: true });
  const [googleBusy, setGoogleBusy] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [forgotBusy, setForgotBusy] = useState(false);
  const [resetChecking, setResetChecking] = useState(recoveryRequested);
  const [resetReady, setResetReady] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const showGoogle = Platform.OS !== 'ios';

  useEffect(() => {
    if (!recoveryRequested || !ready) return;
    let active = true;
    (async () => {
      const e = await preparePasswordReset(recoveryCode);
      if (!active) return;
      setResetChecking(false);
      if (e) setErr(e);
      else setResetReady(true);
    })();
    return () => { active = false; };
  }, [ready, recoveryRequested, recoveryCode, preparePasswordReset]);

  const doLogin = async (em: string, pw: string) => {
    const e = await app.login(em, pw);
    if (e) setErr(e);
    else router.replace('/');
  };
  const doGoogle = async () => {
    setErr(null);
    setGoogleBusy(true);
    const res = await app.loginWithGoogle();
    if (res.err) {
      setGoogleBusy(false);
      setErr(res.err);
      return;
    }
    // On web the browser is navigating to Google; stay busy until it leaves.
    if (Platform.OS === 'web') return;
    setGoogleBusy(false);
    if (res.pending) router.replace('/onboarding');
    else router.replace('/');
  };
  const doRegister = async () => {
    setInfo(null);
    const e = await app.register({ role: regRole, name, email, phone, pass, biz, bio, area: 'Bukit Bintang, KL', cats: Object.keys(cats).filter((k) => cats[k]) });
    if (e) {
      if (e.startsWith('Check your email to confirm')) {
        setErr(null);
        setInfo(e);
        setTab('login');
        setPass('');
      } else {
        setErr(e);
      }
    } else router.replace('/');
  };
  const doForgot = async () => {
    setErr(null);
    setInfo(null);
    setForgotBusy(true);
    const e = await requestPasswordReset(email);
    setForgotBusy(false);
    if (e) {
      setErr(e);
      return;
    }
    setTab('login');
    setPass('');
    setInfo("If an account exists for that email, we've sent a password reset link. Check your inbox and spam folder.");
  };
  const doReset = async () => {
    setErr(null);
    setInfo(null);
    if (pass !== confirmPass) {
      setErr('Passwords do not match.');
      return;
    }
    setResetBusy(true);
    const e = await updatePassword(pass);
    setResetBusy(false);
    if (e) {
      setErr(e);
      return;
    }
    setPass('');
    setConfirmPass('');
    setResetDone(true);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center' }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {/* Editorial hero on an airy blush wash */}
          <LinearGradient
            colors={GRADS.gBlush}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.35, y: 1 }}
            pointerEvents="none"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 420 }}
          />
          <View style={{ paddingHorizontal: 24, paddingTop: 10, alignItems: 'center' }}>
            <View style={brandSeal}>
              <Image source={require('../../assets/images/logo-full.png')} resizeMode="cover" accessibilityLabel="Glamoora" style={brandMark} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 22 }}>
              <Ionicons name="sparkles" size={12} color={C.rose} />
              <Text style={[kicker, { marginTop: 0 }]}>Beauty, at your door</Text>
            </View>
            <Text style={[headline, { textAlign: 'center' }]}>
              Salon luxury,{'\n'}
              <Text style={{ fontStyle: 'italic', color: C.brand }}>at home.</Text>
            </Text>
            <Text style={[lede, { textAlign: 'center', alignSelf: 'center' }]}>Vetted mobile artists for lashes, brows, nails, hair and massage.</Text>
          </View>

          <View style={sheet}>
            {tab === 'login' || tab === 'signup' ? (
              <View style={tabBar}>
                {(['login', 'signup'] as const).map((t) => (
                  <Pressable key={t} onPress={() => { setTab(t); setErr(null); setInfo(null); }} style={[tabButton, tab === t && tabButtonActive]}>
                    <Text style={{ color: tab === t ? C.brand : C.ink2, fontWeight: '600', fontSize: 13 }}>{t === 'login' ? 'Log in' : 'Sign up'}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {err ? <View style={{ backgroundColor: C.redBg, borderRadius: R.md, padding: 11, marginBottom: 12 }}><Text style={{ color: C.red, fontSize: 13 }}>{err}</Text></View> : null}
            {info ? <View style={{ backgroundColor: C.blushSoft, borderRadius: R.md, padding: 11, marginBottom: 12, borderWidth: 1, borderColor: C.brand100 }}><Text style={{ color: C.brand700, fontSize: 13 }}>{info}</Text></View> : null}

            {tab === 'login' ? (
              <View>
                <Text style={lbl}>Email</Text>
                <AuthInput icon="mail-outline" value={email} onChangeText={setEmail} placeholder="you@email.com" autoCapitalize="none" keyboardType="email-address" />
                <Text style={lbl}>Password</Text>
                <AuthInput
                  icon="lock-closed-outline"
                  value={pass}
                  onChangeText={setPass}
                  placeholder="Enter your password"
                  secureTextEntry={!showPass}
                  right={<EyeToggle visible={showPass} onToggle={() => setShowPass((v) => !v)} label={showPass ? 'Hide password' : 'Show password'} />}
                />
                <Pressable
                  onPress={() => { setTab('forgot'); setErr(null); setInfo(null); }}
                  style={forgotLink}
                  accessibilityRole="button"
                  accessibilityLabel="Forgot password?"
                >
                  <Text style={forgotLinkText}>Forgot password?</Text>
                </Pressable>
                <Pressable style={({ pressed }) => [primaryBtn, { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] }]} onPress={() => doLogin(email, pass)}>
                  <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <Text style={primaryText}>Continue to Glamoora</Text><Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} />
                </Pressable>
              </View>
            ) : tab === 'signup' ? (
              <View>
                <View style={[tabBar, { marginBottom: 2 }]}>
                  {(['customer', 'provider'] as const).map((r) => (
                    <Pressable key={r} onPress={() => setRegRole(r)} style={[tabButton, regRole === r && tabButtonActive]}>
                      <Text style={{ color: regRole === r ? C.brand : C.ink2, fontWeight: '600', fontSize: 12.5 }}>{r === 'customer' ? 'I am a customer' : 'I am a professional'}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={lbl}>Name</Text><AuthInput icon="person-outline" value={name} onChangeText={setName} placeholder="Your full name" />
                <Text style={lbl}>Email</Text><AuthInput icon="mail-outline" value={email} onChangeText={setEmail} placeholder="you@email.com" autoCapitalize="none" keyboardType="email-address" />
                <Text style={lbl}>Phone</Text><AuthInput icon="call-outline" value={phone} onChangeText={setPhone} placeholder="+60 12-000 0000" keyboardType="phone-pad" />
                <Text style={lbl}>Password</Text>
                <AuthInput
                  icon="lock-closed-outline"
                  value={pass}
                  onChangeText={setPass}
                  placeholder="At least 8 characters, letters + numbers"
                  secureTextEntry={!showPass}
                  right={<EyeToggle visible={showPass} onToggle={() => setShowPass((v) => !v)} label={showPass ? 'Hide password' : 'Show password'} />}
                />
                {regRole === 'provider' ? (
                  <View>
                    <Text style={lbl}>Full name, nickname or username</Text><AuthInput icon="person-outline" value={biz} onChangeText={setBiz} placeholder="e.g. Aina Faridah, Aina or @ainalash" />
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
                <Pressable style={({ pressed }) => [primaryBtn, { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] }]} onPress={doRegister}>
                  <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <Text style={primaryText}>{regRole === 'provider' ? 'Create professional account' : 'Create account'}</Text><Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} />
                </Pressable>
              </View>
            ) : tab === 'forgot' ? (
              <View>
                <Pressable
                  onPress={() => { setTab('login'); setErr(null); setInfo(null); }}
                  style={backLink}
                  accessibilityRole="button"
                  accessibilityLabel="Back to log in"
                >
                  <Ionicons name="arrow-back" size={16} color={C.brand700} />
                  <Text style={backLinkText}>Back to log in</Text>
                </Pressable>
                <Text style={sectionTitle}>Reset your password</Text>
                <Text style={helperText}>{"Enter the email for your Glamoora account and we'll send you a secure link to choose a new password."}</Text>
                <Text style={lbl}>Email</Text>
                <AuthInput icon="mail-outline" value={email} onChangeText={setEmail} placeholder="you@email.com" autoCapitalize="none" keyboardType="email-address" />
                <Pressable
                  style={({ pressed }) => [primaryBtn, { opacity: pressed || forgotBusy ? 0.9 : 1, transform: [{ scale: pressed && !forgotBusy ? 0.99 : 1 }] }]}
                  onPress={doForgot}
                  disabled={forgotBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Send password reset link"
                >
                  <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <Text style={primaryText}>{forgotBusy ? 'Sending reset link...' : 'Send reset link'}</Text>
                  {!forgotBusy ? <Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} /> : null}
                </Pressable>
              </View>
            ) : (
              <View>
                {resetDone ? (
                  <View>
                    <Text style={sectionTitle}>Password updated</Text>
                    <Text style={helperText}>{"You're signed in with your new password."}</Text>
                    <Pressable
                      style={({ pressed }) => [primaryBtn, { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] }]}
                      onPress={() => router.replace('/')}
                      accessibilityRole="button"
                      accessibilityLabel="Continue to Glamoora"
                    >
                      <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                      <Text style={primaryText}>Continue to Glamoora</Text><Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} />
                    </Pressable>
                  </View>
                ) : resetChecking ? (
                  <View style={{ alignItems: 'center', paddingVertical: 28, gap: 10 }}>
                    <ActivityIndicator color={C.brand} />
                    <Text style={helperText}>Checking your reset link...</Text>
                  </View>
                ) : !resetReady ? (
                  <View>
                    <Text style={sectionTitle}>Reset link needed</Text>
                    <Text style={helperText}>Request a fresh link and open it to choose a new password.</Text>
                    <Pressable
                      style={({ pressed }) => [primaryBtn, { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] }]}
                      onPress={() => { setTab('forgot'); setErr(null); setInfo(null); }}
                      accessibilityRole="button"
                      accessibilityLabel="Request a new reset link"
                    >
                      <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                      <Text style={primaryText}>Request a new link</Text><Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} />
                    </Pressable>
                  </View>
                ) : (
                  <View>
                    <Text style={sectionTitle}>Choose a new password</Text>
                    <Text style={helperText}>Use at least 8 characters with letters and numbers.</Text>
                    <Text style={lbl}>New password</Text>
                    <AuthInput
                      icon="lock-closed-outline"
                      value={pass}
                      onChangeText={setPass}
                      placeholder="At least 8 characters, letters + numbers"
                      secureTextEntry={!showNewPass}
                      right={<EyeToggle visible={showNewPass} onToggle={() => setShowNewPass((v) => !v)} label={showNewPass ? 'Hide new password' : 'Show new password'} />}
                    />
                    <Text style={lbl}>Confirm new password</Text>
                    <AuthInput
                      icon="lock-closed-outline"
                      value={confirmPass}
                      onChangeText={setConfirmPass}
                      placeholder="Re-enter your new password"
                      secureTextEntry={!showConfirmPass}
                      right={<EyeToggle visible={showConfirmPass} onToggle={() => setShowConfirmPass((v) => !v)} label={showConfirmPass ? 'Hide password confirmation' : 'Show password confirmation'} />}
                    />
                    <Pressable
                      style={({ pressed }) => [primaryBtn, { opacity: pressed || resetBusy ? 0.9 : 1, transform: [{ scale: pressed && !resetBusy ? 0.99 : 1 }] }]}
                      onPress={doReset}
                      disabled={resetBusy}
                      accessibilityRole="button"
                      accessibilityLabel="Set new password"
                    >
                      <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                      <Text style={primaryText}>{resetBusy ? 'Updating password...' : 'Set new password'}</Text>
                      {!resetBusy ? <Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} /> : null}
                    </Pressable>
                    <Pressable
                      onPress={() => { setTab('forgot'); setErr(null); setInfo(null); }}
                      style={backLink}
                      accessibilityRole="button"
                      accessibilityLabel="Need a new reset link?"
                    >
                      <Text style={backLinkText}>Need a new reset link?</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}

            {showGoogle && (tab === 'login' || tab === 'signup') ? (
              <>
                <View style={orRow}><View style={demoLine} /><Text style={demoLabel}>or continue with</Text><View style={demoLine} /></View>
                <Pressable
                  style={({ pressed }) => [googleBtn, { opacity: googleBusy || pressed ? 0.75 : 1, transform: [{ scale: pressed && !googleBusy ? 0.99 : 1 }] }]}
                  onPress={doGoogle}
                  disabled={googleBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Continue with Google"
                >
                  {googleBusy ? <ActivityIndicator size="small" color={C.ink2} /> : <Image source={require('../../assets/images/google-logo.png')} style={googleLogo} resizeMode="contain" />}
                  <Text style={googleText}>{googleBusy ? 'Connecting to Google…' : 'Continue with Google'}</Text>
                </Pressable>
              </>
            ) : null}
          </View>

          <TrustCard />

          <Text style={copyright}>
            Glamoora © {new Date().getFullYear()} Astra Martech Lab (TR0336467-X). All rights reserved.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function TrustCard() {
  const items = [
    { icon: 'shield-checkmark-outline', label: 'Vetted travelling pros' },
    { icon: 'id-card-outline', label: 'Background checked' },
    { icon: 'medkit-outline', label: 'Sterile kit guarantee' },
  ] as const;
  return (
    <View style={trustCard}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <Ionicons name="sparkles" size={14} color={C.rose} />
        <Text style={trustTitle}>The Glamour Standard</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {items.map((it) => (
          <View key={it.label} style={trustPill}>
            <Ionicons name={it.icon} size={14} color={C.brand700} />
            <Text style={trustText}>{it.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function AuthInput({ icon, style, right, ...props }: TextInputProps & { icon: keyof typeof Ionicons.glyphMap; right?: React.ReactNode }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[inputWrap, focused && inputWrapFocus]}>
      <Ionicons name={icon} size={18} color={focused ? C.brand700 : C.ink3} />
      <TextInput
        {...props}
        onFocus={(e) => { setFocused(true); props.onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); props.onBlur?.(e); }}
        placeholderTextColor={C.ink3}
        style={[input, style]}
      />
      {right}
    </View>
  );
}

function EyeToggle({ visible, onToggle, label }: { visible: boolean; onToggle: () => void; label: string }) {
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={18} color={C.ink3} />
    </Pressable>
  );
}

// Complete lockup on its own #F9BCDB field, shown as a rounded seal so the
// bottom swirl is never cropped.
const brandSeal: ViewStyle = {
  padding: 5, borderRadius: 34,
  backgroundColor: 'rgba(255,255,255,0.55)',
  borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)',
  boxShadow: '0 14px 30px -14px rgba(122,31,66,0.35)',
} as any;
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
const inputWrapFocus: ViewStyle = {
  borderColor: C.brand600,
  backgroundColor: C.white,
  boxShadow: '0 0 0 3px rgba(122,31,66,0.10)',
} as any;
const input: TextStyle = { flex: 1, paddingVertical: 13, fontSize: 14.5, color: C.ink };
const primaryBtn: ViewStyle = {
  borderRadius: 999, paddingVertical: 15, alignItems: 'center', justifyContent: 'center', marginTop: 18,
  overflow: 'hidden',
  boxShadow: GLASS.ctaShadow,
} as any;
const sectionTitle: TextStyle = { fontFamily: SERIF, fontSize: 23, lineHeight: 28, color: C.ink, fontWeight: '600', letterSpacing: -0.2 };
const helperText: TextStyle = { fontSize: 13, lineHeight: 20, color: C.ink2, marginTop: 6 };
const forgotLink: ViewStyle = { alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 };
const forgotLinkText: TextStyle = { fontSize: 13, fontWeight: '600', color: C.brand700 };
const backLink: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 44 };
const backLinkText: TextStyle = { fontSize: 13, fontWeight: '600', color: C.brand700 };
const primaryText: TextStyle = { color: C.white, fontWeight: '600', fontSize: 14, letterSpacing: 0.2 };
const arrow: TextStyle = { position: 'absolute', right: 18 };
const googleBtn: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
  paddingVertical: 14, borderRadius: 999,
  backgroundColor: C.white, borderWidth: 1, borderColor: C.line2,
};
const googleLogo: ImageStyle = { width: 18, height: 18 };
const googleText: TextStyle = { fontSize: 14, fontWeight: '600', color: C.ink };
const orRow: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18, marginBottom: 12 };
const demoLine: ViewStyle = { height: 1, backgroundColor: C.line, flex: 1 };
const demoLabel: TextStyle = { textAlign: 'center', fontSize: 10, color: C.ink3, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' };
const trustCard: ViewStyle = {
  backgroundColor: C.blushSoft,
  borderWidth: 1, borderColor: C.brand50,
  borderRadius: 20,
  padding: 16,
  marginTop: 16, marginHorizontal: 16,
};
const trustTitle: TextStyle = { fontFamily: SERIF, fontSize: 15.5, fontWeight: '600', color: C.ink, letterSpacing: -0.2 };
const trustPill: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', gap: 6,
  backgroundColor: C.white, borderWidth: 1, borderColor: C.brand100,
  borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7,
};
const trustText: TextStyle = { fontSize: 11.5, fontWeight: '600', color: C.ink2 };
