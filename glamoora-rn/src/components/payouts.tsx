import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { Dimensions, Modal, Pressable, ScrollView, Text, TextInput, View, type ViewStyle } from 'react-native';
import { payoutAccountOf, savePayoutAccount } from '../db/core';
import { useApp } from '../store';
import { C, R } from '../theme';
import { Btn, Card, Pill } from './ui';

const BANKS = [
  'Maybank', 'CIMB Bank', 'Public Bank', 'RHB Bank', 'Hong Leong Bank', 'AmBank',
  'Bank Islam', 'Bank Rakyat', 'BSN', 'Alliance Bank', 'Affin Bank', 'Bank Muamalat',
  'UOB', 'OCBC Bank', 'HSBC', 'Standard Chartered', 'MBSB Bank', 'Agrobank',
];

function BankPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const trigger = useRef<View>(null);
  const options = value && !BANKS.includes(value) ? [value, ...BANKS] : BANKS;
  const openList = () => {
    trigger.current?.measureInWindow((x, y, w, h) => {
      setAnchor({ x, y, w, h });
      setOpen(true);
    });
  };
  return (
    <View>
      <View ref={trigger} collapsable={false}>
        <Pressable
          onPress={openList}
          accessibilityRole="button"
          accessibilityLabel="Select bank name"
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: C.line2, borderRadius: R.md, backgroundColor: C.bg, padding: 11, paddingHorizontal: 12 }}
        >
          <Text style={{ fontSize: 14, color: value ? C.ink : C.ink3 }}>{value || 'Select your bank'}</Text>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={C.ink3} />
        </Pressable>
      </View>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(28,24,21,0.35)' }} onPress={() => setOpen(false)}>
          <View
            style={{
              position: 'absolute',
              top: Math.min(anchor.y + anchor.h + 6, Math.max(12, Dimensions.get('window').height - 292)),
              left: anchor.x,
              width: anchor.w,
              maxHeight: 280,
              backgroundColor: C.white,
              borderRadius: R.md,
              borderWidth: 1,
              borderColor: C.line,
              boxShadow: '0 10px 24px -12px rgba(28,24,21,0.28)',
            }}
          >
            <ScrollView keyboardShouldPersistTaps="handled">
              {options.map((b) => (
                <Pressable
                  key={b}
                  onPress={() => { onChange(b); setOpen(false); }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 13, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.line }}
                >
                  <Text style={{ flex: 1, fontSize: 13.5, color: C.ink, fontWeight: b === value ? '700' : '400' }}>{b}</Text>
                  {b === value ? <Ionicons name="checkmark" size={16} color={C.brand700} /> : null}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

/**
 * Restricted payout account form: the provider submits the bank account that
 * receives their Friday 8:00 pm (MYT) payout after the 10% platform commission.
 * Rendered in Studio, Settings and the dashboard setup flow.
 */
export function PayoutAccountForm({ providerId, style }: { providerId: string; style?: ViewStyle }) {
  const app = useApp();
  const saved = payoutAccountOf(providerId);
  const [bank, setBank] = useState(saved?.bankName || '');
  const [acct, setAcct] = useState(saved?.accountNumber || '');
  const [holder, setHolder] = useState(saved?.accountHolderName || '');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    const r = await savePayoutAccount(providerId, { bankName: bank, accountNumber: acct, accountHolderName: holder });
    setBusy(false);
    if (r.err) {
      app.showToast(r.err);
      return;
    }
    app.bump();
    app.showToast('Bank details saved for Friday payouts');
  };

  const masked = saved ? saved.accountNumber.replace(/\d(?=\d{4})/g, '•') : '';
  return (
    <Card style={style}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name="wallet-outline" size={16} color={C.brand700} />
        <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.ink, flex: 1 }}>Banking & payouts</Text>
        <Pill status={saved ? 'confirmed' : 'pending'} label={saved ? 'Ready' : 'Missing'} />
      </View>
      <Text style={{ fontSize: 12, color: C.ink3, marginTop: 5, lineHeight: 17 }}>
        Every Friday at 8:00 pm (MYT), after the 10% platform commission, net earnings are transferred to this bank
        account. Earnings cleared before the Friday 12:00 pm (MYT) cut-off join that day&apos;s run; later earnings
        move to the next Friday. Payouts wait until bank details are submitted.
      </Text>
      {saved ? (
        <View style={{ marginTop: 10, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: R.sm, padding: 11 }}>
          <Text style={{ fontSize: 13, color: C.ink, fontWeight: '600' }}>{saved.bankName}</Text>
          <Text style={{ fontSize: 12.5, color: C.ink2, marginTop: 2 }}>{masked}</Text>
          <Text style={{ fontSize: 12, color: C.ink3, marginTop: 2 }}>{saved.accountHolderName}</Text>
        </View>
      ) : null}
      <View style={{ marginTop: 10, gap: 8 }}>
        <BankPicker value={bank} onChange={setBank} />
        <TextInput style={inp} value={acct} onChangeText={setAcct} placeholder="Bank account number" placeholderTextColor={C.ink3} keyboardType="number-pad" />
        <TextInput style={inp} value={holder} onChangeText={setHolder} placeholder="Account holder full name" placeholderTextColor={C.ink3} />
        <Btn label={busy ? 'Saving…' : saved ? 'Update bank details' : 'Submit bank details'} variant="p" size="sm" block disabled={busy} onPress={() => void save()} />
      </View>
      <Text style={{ fontSize: 10.5, color: C.ink3, marginTop: 8, lineHeight: 15 }}>
        Restricted: only you and Glamoora admins can view these bank details. Customers never see them.
      </Text>
    </Card>
  );
}

const inp = { borderWidth: 1, borderColor: C.line2, borderRadius: R.md, backgroundColor: C.bg, padding: 11, fontSize: 14, color: C.ink } as const;
