import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import {
  Image, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
  TextInputProps, ViewStyle,
} from 'react-native';
import { AV_COLORS, C, GLASS, GRADS, R, SERIF } from '../theme';
import { hashNum } from '../utils';

/* ---------- Button ---------- */
export function Btn({
  label, onPress, variant = 'p', size = 'md', block, disabled, style, icon,
}: {
  label: string;
  onPress?: () => void;
  variant?: 'p' | 'b' | 'o' | 'd' | 'w';
  size?: 'xs' | 'sm' | 'md';
  block?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const bg = { p: C.act, b: C.brand, o: C.white, d: C.redBg, w: C.amberBg }[variant];
  const fg = { p: C.white, b: C.white, o: C.ink, d: C.red, w: C.amber }[variant];
  const pad = { xs: [5, 10] as const, sm: [8, 14] as const, md: [13, 20] as const }[size];
  const fs = { xs: 11.5, sm: 12.5, md: 14 }[size];
  const outline = variant === 'o';
  const primary = variant === 'p';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.btn,
        {
          paddingVertical: pad[0],
          paddingHorizontal: pad[1],
          borderRadius: R.pill,
          opacity: disabled ? 0.45 : pressed ? 0.88 : 1,
          transform: [{ scale: pressed && !disabled ? 0.985 : 1 }],
          borderWidth: outline ? 1 : 0,
          borderColor: C.line2,
          backgroundColor: primary ? 'transparent' : bg,
          overflow: 'hidden',
        },
        primary && styles.btnPrimary,
        block && styles.flex1,
        style,
      ]}
    >
      {primary && (
        <LinearGradient colors={GRADS.gRose} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      )}
      {icon && <Ionicons name={icon} size={fs + 2} color={fg} style={{ marginRight: 6 }} />}
      <Text style={{ color: fg, fontSize: fs, fontWeight: '600', letterSpacing: 0.2 }}>{label}</Text>
    </Pressable>
  );
}

/* ---------- Chip ---------- */
export function Chip({
  children, on, mono, onPress, style,
}: {
  children: React.ReactNode;
  on?: boolean;
  mono?: boolean;
  onPress?: () => void;
  style?: ViewStyle;
}) {
  const bg = on ? C.brand : mono ? C.white : C.brand50;
  const fg = on ? C.white : mono ? C.ink2 : C.brand700;
  const border = on ? C.brand : mono ? C.line2 : C.brand100;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: bg,
          borderColor: border,
          opacity: pressed ? 0.82 : 1,
          transform: [{ scale: pressed ? 0.97 : 1 }],
        },
        on && { boxShadow: '0 4px 10px -6px rgba(122,31,66,0.6)' } as any,
        style,
      ]}
    >
      <Text style={{ color: fg, fontSize: 12, fontWeight: '600' }}>{children}</Text>
    </Pressable>
  );
}

/* ---------- Card ---------- */
export function Card({
  children, flush, style, onPress,
}: {
  children: React.ReactNode;
  flush?: boolean;
  style?: ViewStyle;
  onPress?: () => void;
}) {
  const inner = (
    <View
      style={[
        styles.card,
        flush && { padding: 0, overflow: 'hidden' },
        onPress && { cursor: 'pointer' },
        style,
      ]}
    >
      {children}
    </View>
  );
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [{ opacity: pressed ? 0.94 : 1, transform: [{ scale: pressed ? 0.995 : 1 }] }]}>
        {inner}
      </Pressable>
    );
  }
  return inner;
}

/* ---------- Form ---------- */
export function Field({ label, children, row }: { label: string; children: React.ReactNode; row?: React.ReactNode }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {row}
    </View>
  );
}
export function Inp({ style, onFocus, onBlur, ...props }: TextInputProps) {
  const [focused, setFocused] = React.useState(false);
  return (
    <TextInput
      {...props}
      onFocus={(e) => { setFocused(true); onFocus?.(e); }}
      onBlur={(e) => { setFocused(false); onBlur?.(e); }}
      placeholderTextColor={C.ink3}
      style={[styles.inp, focused && styles.inpFocus, style]}
    />
  );
}
export function ErrBox({ msg }: { msg: string | null }) {
  if (!msg) return null;
  return (
    <View style={{ backgroundColor: C.redBg, borderRadius: R.md, padding: 11, marginBottom: 12 }}>
      <Text style={{ color: C.red, fontSize: 13 }}>{msg}</Text>
    </View>
  );
}

/* ---------- Segmented ---------- */
export function Seg({
  options, value, onChange, style,
}: {
  options: { key: string; label: string }[];
  value: string;
  onChange: (k: string) => void;
  style?: ViewStyle;
}) {
  return (
    <View style={[styles.seg, style]}>
      {options.map((o) => (
        <Pressable key={o.key} onPress={() => onChange(o.key)} style={[styles.segBtn, value === o.key && styles.segBtnOn]}>
          <Text style={{ color: value === o.key ? C.ink : C.ink2, fontSize: 13, fontWeight: '600' }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/* ---------- Status pill ---------- */
const PILL: Record<string, { bg: string; fg: string; label: string }> = {
  pending: { bg: C.amberBg, fg: C.amber, label: 'Pending' },
  confirmed: { bg: C.greenBg, fg: C.green, label: 'Confirmed' },
  rejected: { bg: C.redBg, fg: C.red, label: 'Declined' },
  cancelled: { bg: '#EAE3D8', fg: C.ink3, label: 'Cancelled' },
  completed: { bg: C.plum, fg: C.white, label: 'Completed' },
  no_show: { bg: C.redBg, fg: C.red, label: 'No-show' },
  verified: { bg: C.greenBg, fg: C.green, label: 'Verified' },
  unverified: { bg: '#EAE3D8', fg: C.ink3, label: 'Unverified' },
};
export function Pill({ status, label }: { status: string; label?: string }) {
  const p = PILL[status] || { bg: '#EAE3D8', fg: C.ink3, label: status };
  const L = label || p.label;
  return (
    <View style={{ backgroundColor: p.bg, borderRadius: R.pill, paddingHorizontal: 10, paddingVertical: 3.5, flexDirection: 'row', alignItems: 'center' }}>
      {status === 'verified' && <Ionicons name="shield-checkmark" size={12} color={p.fg} style={{ marginRight: 4 }} />}
      <Text style={{ color: p.fg, fontSize: 11, fontWeight: '700' }}>{L}</Text>
    </View>
  );
}

/* ---------- Stars ---------- */
export function Stars({ n, size = 12 }: { n: number; size?: number }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Ionicons key={i} name={i <= n ? 'star' : 'star-outline'} size={size} color={C.gold} style={{ marginRight: 1 }} />
      ))}
    </View>
  );
}
export function StarPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, marginVertical: 14 }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Pressable key={i} onPress={() => onChange(i)}>
          <Ionicons name={i <= value ? 'star' : 'star-outline'} size={38} color={i <= value ? C.gold : C.line2} />
        </Pressable>
      ))}
    </View>
  );
}
export function Avatar({ name, size = 46, uri }: { name: string; size?: number; uri?: string }) {
  if (uri) {
    return (
      <Image
        source={{ uri }}
        accessibilityLabel={name}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.brand50 }}
      />
    );
  }
  const color = AV_COLORS[hashNum(name) % AV_COLORS.length];
  const init = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: C.white, fontWeight: '700', fontSize: size * 0.34 }}>{init}</Text>
    </View>
  );
}

/* ---------- misc ---------- */
export function SectionTitle({ title, action, onAction, accent }: { title: string; action?: string; onAction?: () => void; accent?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flexShrink: 1 }}>
        {accent ? <View style={{ width: 3, height: 16, borderRadius: 2, backgroundColor: C.rose }} /> : null}
        <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', letterSpacing: -0.2 }}>{title}</Text>
      </View>
      {action && (
        <Pressable onPress={onAction} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 1 }}>
          <Text style={{ fontSize: 12.5, color: C.brand700, fontWeight: '600' }}>{action}</Text>
          <Ionicons name="chevron-forward" size={13} color={C.brand700} />
        </Pressable>
      )}
    </View>
  );
}
export function Row({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10 }, style]}>{children}</View>;
}
export function Sp() {
  return <View style={{ flex: 1 }} />;
}
export function HScroll({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 12, paddingRight: 16, ...style }}
    >
      {children}
    </ScrollView>
  );
}
export function Empty({ icon, title, text, action, onAction }: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 44, paddingHorizontal: 20 }}>
      <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: C.blushSoft, borderWidth: 1, borderColor: C.brand50, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={32} color={C.brand700} />
      </View>
      <Text style={{ fontFamily: SERIF, color: C.ink, fontSize: 17, marginTop: 14, letterSpacing: -0.2 }}>{title}</Text>
      <Text style={{ color: C.ink3, fontSize: 12.5, textAlign: 'center', marginTop: 5, maxWidth: 260, lineHeight: 18 }}>{text}</Text>
      {action && (
        <Btn label={action} variant="p" size="sm" onPress={onAction} style={{ marginTop: 16 }} />
      )}
    </View>
  );
}
export function StatBox({ value, label, small }: { value: string; label: string; small?: boolean }) {
  return (
    <View style={{
      flex: 1,
      backgroundColor: GLASS.statBg,
      borderWidth: 1,
      borderColor: GLASS.statBorder,
      borderRadius: R.md,
      paddingVertical: 11,
      paddingHorizontal: 6,
      alignItems: 'center',
      boxShadow: GLASS.cardShadow,
    } as any}>
      <Text style={{ fontFamily: SERIF, fontSize: small ? 13 : 17, color: C.ink, fontWeight: '700' }}>{value}</Text>
      <Text style={{ fontSize: 9.5, color: C.ink3, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 2 }}>{label}</Text>
    </View>
  );
}
export function SwitchRow({ title, sub, value, onValueChange, tint }: { title: string; sub?: string; value: boolean; onValueChange: (v: boolean) => void; tint?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '600' }}>{title}</Text>
        {sub && <Text style={{ fontSize: 11.5, color: C.ink3 }}>{sub}</Text>}
      </View>
      <Switch value={value} onValueChange={onValueChange} trackColor={{ false: C.line2, true: tint || C.brand }} thumbColor={C.white} />
    </View>
  );
}
export function Note({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return (
    <View style={[{ backgroundColor: C.brand50, borderWidth: 1, borderColor: C.brand100, borderRadius: R.md, padding: 11, marginTop: 10 }, style]}>
      <Text style={{ fontSize: 11.5, color: C.ink2, lineHeight: 17 }}>{children}</Text>
    </View>
  );
}
export function LRow({ icon, title, sub, right, style }: { icon?: keyof typeof Ionicons.glyphMap; title: string; sub?: string; right?: React.ReactNode; style?: ViewStyle }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.line, ...style }}>
      {icon && (
        <View style={{ width: 38, height: 38, borderRadius: R.md, backgroundColor: C.brand50, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={18} color={C.brand700} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '600' }}>{title}</Text>
        {sub && <Text style={{ fontSize: 11.5, color: C.ink3 }} numberOfLines={1}>{sub}</Text>}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  btnPrimary: { boxShadow: GLASS.ctaShadow },
  flex1: { flex: 1 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: R.pill, borderWidth: 1,
    alignSelf: 'flex-start',
  },
  // Minimal card: flat white, hairline, paper-soft shadow.
  card: {
    backgroundColor: GLASS.cardBg,
    borderWidth: 1,
    borderColor: GLASS.cardBorder,
    borderRadius: R.lg,
    padding: 16,
    boxShadow: GLASS.cardShadow,
  },
  label: { fontSize: 11, fontWeight: '600', color: C.ink3, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 6 },
  inp: {
    borderWidth: 1, borderColor: C.line2, borderRadius: R.md,
    backgroundColor: C.white,
    paddingVertical: 12, paddingHorizontal: 14, fontSize: 14.5, color: C.ink,
  },
  inpFocus: {
    borderColor: C.brand600,
    boxShadow: '0 0 0 3px rgba(122,31,66,0.10)',
  },
  seg: { flexDirection: 'row', backgroundColor: '#EDE7DC', borderRadius: R.md, padding: 3, gap: 3 },
  segBtn: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 11 },
  segBtnOn: {
    backgroundColor: C.white,
    boxShadow: '0 1px 2px rgba(28,24,21,0.10), 0 1px 0 rgba(255,255,255,0.9) inset',
  },
});
