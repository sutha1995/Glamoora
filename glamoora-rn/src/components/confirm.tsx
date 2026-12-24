import React from 'react';
import { Modal, Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import { C, R, SERIF } from '../theme';
import { Btn } from './ui';

/** Bottom-sheet confirmation used before destructive or session-ending actions. */
export function ConfirmSheet({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onCancel}>
      <View style={overlay}>
        <Pressable style={abs} onPress={onCancel} accessibilityLabel="Close dialog" />
        <View style={sheet}>
          <Text style={sheetTitle}>{title}</Text>
          <Text style={sheetBody}>{body}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label={cancelLabel} variant="o" size="sm" block style={{ minHeight: 44 }} onPress={onCancel} />
            <Btn label={confirmLabel} variant="d" size="sm" block style={{ minHeight: 44 }} onPress={onConfirm} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const overlay: ViewStyle = {
  flex: 1,
  backgroundColor: 'rgba(28,24,21,0.45)',
  justifyContent: 'flex-end',
  alignItems: 'center',
};
const abs: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
const sheet: ViewStyle = {
  width: '100%',
  maxWidth: 560,
  backgroundColor: C.bg,
  borderTopWidth: 1,
  borderColor: C.line,
  borderTopLeftRadius: R.xl,
  borderTopRightRadius: R.xl,
  padding: 18,
  paddingBottom: 30,
};
const sheetTitle: TextStyle = { fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: '600', marginBottom: 10 };
const sheetBody: TextStyle = { color: C.ink2, fontSize: 13.5, lineHeight: 20, marginBottom: 14 };
