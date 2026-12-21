/**
 * Customer-service support (replaces PRD Phase 13 chat).
 *
 * There is no in-app messaging: every question goes to the Glamoora team by
 * email. Opening the composer is a plain `mailto:` link, so it works on web
 * (the user's mail client) and on device (the default mail app) with no
 * extra dependency.
 */
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { hitpayConfigured } from '../payments/hitpay';
import { useApp } from '../store';
import { C, R, SERIF } from '../theme';
import { Avatar, Btn, Card, Note, Row } from './ui';

export const SUPPORT_EMAIL = 'info@astramartechlab.com';

export const LEGAL_URLS = {
  privacy: 'https://glamoora.app/privacy.html',
  terms: 'https://glamoora.app/terms.html',
  refund: 'https://glamoora.app/refund.html',
} as const;

export function openLegal(kind: keyof typeof LEGAL_URLS): void {
  Linking.openURL(LEGAL_URLS[kind]);
}

/** Open the user's mail app with the support address pre-filled. */
export function openSupportEmail(subject = 'Glamoora support request'): void {
  Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`);
}

export function SupportPanel() {
  const app = useApp();
  const u = app.user;

  const subject = u ? `Glamoora support — ${u.name} (${u.role})` : 'Glamoora support request';

  return (
    <View>
      <Card style={{ alignItems: 'center', paddingVertical: 22 }}>
        <View style={{ width: 64, height: 64, borderRadius: R.lg, backgroundColor: C.brand50, alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
          <Ionicons name="mail-outline" size={30} color={C.brand700} />
        </View>
        <Text style={{ fontFamily: SERIF, fontSize: 20, color: C.ink, fontWeight: '600' }}>We reply by email</Text>
        <Text style={{ color: C.ink2, fontSize: 13, textAlign: 'center', marginTop: 8, lineHeight: 19, paddingHorizontal: 8 }}>
          Questions about a booking, a studio, your account or verification all reach the Glamoora
          customer-service team at
        </Text>
        <Pressable onPress={() => openSupportEmail(subject)} hitSlop={6}>
          <Text style={{ color: C.brand700, fontSize: 14, fontWeight: '700', marginTop: 8 }}>{SUPPORT_EMAIL}</Text>
        </Pressable>
        <View style={{ alignSelf: 'stretch', marginTop: 16, gap: 8 }}>
          <Btn label="Email customer service" variant="p" onPress={() => openSupportEmail(subject)} icon="mail-outline" />
        </View>
      </Card>

      <Card style={{ marginTop: 12 }}>
        <Row style={{ gap: 10 }}>
          <Avatar name="GS" size={34} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '700' }}>What to include</Text>
            <Text style={{ fontSize: 12, color: C.ink2, marginTop: 2, lineHeight: 17 }}>
              Your account email and, for booking issues, the booking reference (starts with “GLM-”).
              For studios: the studio name and what happened.
            </Text>
          </View>
        </Row>
      </Card>

      <Note>
        {hitpayConfigured()
          ? 'Glamoora never asks for card details over email. Payments are processed securely by HitPay.'
          : 'Glamoora never asks for card details over email, and payments in this build are mocked.'}
      </Note>
    </View>
  );
}
