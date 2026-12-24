import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ImageStyle, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../store';
import { C, GLASS, GRADS, R, SERIF } from '../theme';

export default function ResetPasswordScreen() {
  const app = useApp();
  const { ready, preparePasswordReset, updatePassword, logout } = app;
  const params = useLocalSearchParams() as { code?: string; token_hash?: string; type?: string; done?: string };
  const doneParam = params.done === '1';

  const [done, setDone] = useState(doneParam);
  const [checking, setChecking] = useState(!doneParam);
  const [linkReady, setLinkReady] = useState(false);
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const [pass, setPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (done || !ready) return;
    let active = true;
    (async () => {
      const e = await preparePasswordReset(typeof params.code === 'string' ? params.code : undefined);
      if (!active) return;
      setChecking(false);
      if (e) setLinkErr(e);
      else setLinkReady(true);
    })();
    return () => { active = false; };
  }, [ready, done, params.code, preparePasswordReset]);

  const doReset = async () => {
    setErr(null);
    if (!pass) {
      setErr('Choose a new password.');
      return;
    }
    if (pass !== confirmPass) {
      setErr('Passwords do not match.');
      return;
    }
    setBusy(true);
    const e = await updatePassword(pass);
    setBusy(false);
    if (e) {
      setErr(e);
      return;
    }
    setPass('');
    setConfirmPass('');
    logout();
    setDone(true);
    router.replace({ pathname: '/reset-password', params: { done: '1' } });
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center' }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <LinearGradient
            colors={GRADS.gBlush}
            start={{ x: 0, y: 0 }}
            end={{ x: 0.35, y: 1 }}
            pointerEvents="none"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 320 }}
          />
          <View style={{ paddingHorizontal: 24, paddingTop: 10, alignItems: 'center' }}>
            <View style={brandSeal}>
              <Image source={require('../../assets/images/logo-full.png')} resizeMode="cover" accessibilityLabel="Glamoora" style={brandMark} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 18 }}>
              <Ionicons name="sparkles" size={12} color={C.rose} />
              <Text style={kicker}>Account recovery</Text>
            </View>
            <Text style={[headline, { textAlign: 'center' }]}>
              Reset your{'\n'}
              <Text style={{ fontStyle: 'italic', color: C.brand }}>Glamoora password.</Text>
            </Text>
          </View>

          <View style={sheet}>
            {done ? (
              <View>
                <View style={{ alignItems: 'center', marginBottom: 14 }}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: C.greenBg, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="checkmark" size={32} color={C.green} />
                  </View>
                </View>
                <Text style={sectionTitle}>Password updated</Text>
                <Text style={helperText}>Your Glamoora password has been changed. For your security, we signed you out on this device.</Text>
                <View style={infoBox}>
                  <Text style={infoText}>Please refresh the page and log in again with your new password.</Text>
                </View>
                <Pressable
                  style={({ pressed }) => [primaryBtn, { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] }]}
                  onPress={() => router.replace('/auth')}
                  accessibilityRole="button"
                  accessibilityLabel="Back to log in"
                >
                  <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <Text style={primaryText}>Back to log in</Text><Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} />
                </Pressable>
              </View>
            ) : checking ? (
              <View style={{ alignItems: 'center', paddingVertical: 28, gap: 10 }}>
                <ActivityIndicator color={C.brand} />
                <Text style={helperText}>Verifying your reset link...</Text>
              </View>
            ) : !linkReady ? (
              <View>
                <Text style={sectionTitle}>Reset link needed</Text>
                <Text style={helperText}>{linkErr || 'Open the latest password reset link from your Glamoora email to choose a new password.'}</Text>
                <Pressable
                  style={({ pressed }) => [primaryBtn, { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] }]}
                  onPress={() => router.replace({ pathname: '/auth', params: { tab: 'forgot' } })}
                  accessibilityRole="button"
                  accessibilityLabel="Request a new reset link"
                >
                  <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <Text style={primaryText}>Request a new link</Text><Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} />
                </Pressable>
                <Pressable
                  onPress={() => router.replace('/auth')}
                  style={backLink}
                  accessibilityRole="button"
                  accessibilityLabel="Back to log in"
                >
                  <Ionicons name="arrow-back" size={16} color={C.brand700} />
                  <Text style={backLinkText}>Back to log in</Text>
                </Pressable>
              </View>
            ) : (
              <View>
                <Text style={sectionTitle}>Choose a new password</Text>
                <Text style={helperText}>Use at least 8 characters with letters and numbers.</Text>
                {err ? <View style={{ backgroundColor: C.redBg, borderRadius: R.md, padding: 11, marginTop: 12 }}><Text style={{ color: C.red, fontSize: 13 }}>{err}</Text></View> : null}
                <Text style={lbl}>New password</Text>
                <AuthInput
                  icon="lock-closed-outline"
                  value={pass}
                  onChangeText={(v) => { setPass(v); setErr(null); }}
                  placeholder="At least 8 characters, letters + numbers"
                  secureTextEntry={!showPass}
                  right={<EyeToggle visible={showPass} onToggle={() => setShowPass((v) => !v)} label={showPass ? 'Hide new password' : 'Show new password'} />}
                />
                <Text style={lbl}>Confirm new password</Text>
                <AuthInput
                  icon="lock-closed-outline"
                  value={confirmPass}
                  onChangeText={(v) => { setConfirmPass(v); setErr(null); }}
                  placeholder="Re-enter your new password"
                  secureTextEntry={!showConfirm}
                  right={<EyeToggle visible={showConfirm} onToggle={() => setShowConfirm((v) => !v)} label={showConfirm ? 'Hide password confirmation' : 'Show password confirmation'} />}
                />
                <Pressable
                  style={({ pressed }) => [primaryBtn, { opacity: pressed || busy ? 0.9 : 1, transform: [{ scale: pressed && !busy ? 0.99 : 1 }] }]}
                  onPress={doReset}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Set new password"
                >
                  <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <Text style={primaryText}>{busy ? 'Updating password...' : 'Set new password'}</Text>
                  {!busy ? <Ionicons name="arrow-forward" size={17} color={C.white} style={arrow} /> : null}
                </Pressable>
                <Pressable
                  onPress={() => router.replace({ pathname: '/auth', params: { tab: 'forgot' } })}
                  style={backLink}
                  accessibilityRole="button"
                  accessibilityLabel="Need a new reset link?"
                >
                  <Text style={backLinkText}>Need a new reset link?</Text>
                </Pressable>
                <Pressable
                  onPress={() => router.replace('/auth')}
                  style={backLink}
                  accessibilityRole="button"
                  accessibilityLabel="Back to log in"
                >
                  <Ionicons name="arrow-back" size={16} color={C.brand700} />
                  <Text style={backLinkText}>Back to log in</Text>
                </Pressable>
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

const brandSeal: ViewStyle = {
  padding: 5, borderRadius: 34,
  backgroundColor: 'rgba(255,255,255,0.55)',
  borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)',
  boxShadow: '0 14px 30px -14px rgba(122,31,66,0.35)',
} as any;
const brandMark: ImageStyle = { width: 132, height: 132, borderRadius: 30, alignSelf: 'center' };
const kicker: TextStyle = { fontSize: 11, fontWeight: '700', color: C.ink3, textTransform: 'uppercase', letterSpacing: 2 };
const headline: TextStyle = { fontFamily: SERIF, fontSize: 32, lineHeight: 38, color: C.ink, fontWeight: '600', letterSpacing: -0.5, marginTop: 8 };
const sheet: ViewStyle = {
  backgroundColor: C.white,
  marginTop: 20, marginHorizontal: 16,
  borderRadius: 24,
  paddingHorizontal: 18, paddingTop: 18, paddingBottom: 22,
  borderWidth: 1, borderColor: C.line,
  boxShadow: '0 1px 2px rgba(28,24,21,0.04), 0 18px 40px -28px rgba(28,24,21,0.28)',
} as any;
const copyright: TextStyle = { fontSize: 10.5, color: C.ink3, textAlign: 'center', marginTop: 22, letterSpacing: 0.2, paddingHorizontal: 24 };
const lbl: TextStyle = { fontSize: 11, fontWeight: '600', color: C.ink3, textTransform: 'uppercase', letterSpacing: 0.7, marginBottom: 6, marginTop: 13 };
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
const infoBox: ViewStyle = {
  backgroundColor: C.brand50, borderWidth: 1, borderColor: C.brand100,
  borderRadius: R.md, padding: 12, marginTop: 14,
};
const infoText: TextStyle = { fontSize: 13, lineHeight: 19, color: C.brand700, fontWeight: '600' };
const backLink: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 44, marginTop: 6 };
const backLinkText: TextStyle = { fontSize: 13, fontWeight: '600', color: C.brand700 };
const primaryText: TextStyle = { color: C.white, fontWeight: '600', fontSize: 14, letterSpacing: 0.2 };
const arrow: TextStyle = { position: 'absolute', right: 18 };
