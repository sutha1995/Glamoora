import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, Text, View, type ViewStyle } from 'react-native';
import { deleteAccount } from '../db/core';
import { useApp } from '../store';
import { C, R, SERIF } from '../theme';
import { Btn, Card } from './ui';

export function DeleteAccountCard() {
  const app = useApp();
  const user = app.user;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!user || user.role === 'admin') return null;
  const isProvider = user.role === 'provider';

  const close = () => {
    if (busy) return;
    setOpen(false);
    setErr(null);
  };

  const confirm = async () => {
    setBusy(true);
    setErr(null);
    const res = await deleteAccount();
    setBusy(false);
    if (res) {
      setErr(res);
      return;
    }
    setOpen(false);
    app.logout();
    app.bump();
    router.replace('/');
  };

  return (
    <>
      <Card style={{ marginTop: 14, borderColor: C.redBg }}>
        <Text style={{ color: C.red, fontSize: 13.5, fontWeight: '700' }}>Delete account</Text>
        <Text style={{ color: C.ink3, fontSize: 12.5, marginVertical: 6 }}>
          Permanently close your Glamoora account and remove your personal data.
        </Text>
        <Btn
          label="Delete account"
          variant="d"
          size="sm"
          style={{ alignSelf: 'flex-start', minHeight: 44 }}
          onPress={() => {
            setErr(null);
            setOpen(true);
          }}
        />
      </Card>

      {open ? (
        <View style={overlay}>
          <Pressable style={abs} onPress={close} accessibilityLabel="Close delete account dialog" />
          <View style={sheet}>
            <Text style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600', marginBottom: 10 }}>
              Delete your account?
            </Text>
            <Text style={{ color: C.ink2, fontSize: 13.5, marginBottom: 10 }}>
              This permanently closes your account. Your profile, photos, addresses, notifications, favourites and reviews will be deleted. Completed booking and payout records are kept with your identity removed where needed for legal and accounting purposes.
            </Text>
            {isProvider ? (
              <Text style={{ color: C.ink2, fontSize: 13.5, marginBottom: 10 }}>
                Your studio is removed from search and your services are archived. Active bookings, pending refunds and pending payouts must be resolved first.
              </Text>
            ) : null}
            {err ? (
              <View style={{ backgroundColor: C.redBg, borderRadius: R.md, padding: 11, marginBottom: 12 }}>
                <Text style={{ color: C.red, fontSize: 13 }}>{err}</Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn label="Cancel" variant="o" size="sm" block style={{ minHeight: 44 }} disabled={busy} onPress={close} />
              <Btn
                label={busy ? 'Deleting…' : 'Delete my account'}
                variant="d"
                size="sm"
                block
                style={{ minHeight: 44 }}
                disabled={busy}
                onPress={confirm}
              />
            </View>
          </View>
        </View>
      ) : null}
    </>
  );
}

const overlay: ViewStyle = {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 100,
  backgroundColor: 'rgba(28,24,21,0.45)',
};
const abs: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
const sheet: ViewStyle = {
  position: 'absolute',
  bottom: 0,
  left: 0,
  right: 0,
  backgroundColor: C.bg,
  borderTopWidth: 1,
  borderColor: C.line,
  borderTopLeftRadius: R.xl,
  borderTopRightRadius: R.xl,
  padding: 18,
  paddingBottom: 30,
};
