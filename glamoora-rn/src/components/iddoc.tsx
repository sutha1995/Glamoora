/**
 * Identity-document evidence (PRD-03, PRD §7).
 * Restricted: rendered only inside the owner's Studio screen and the admin
 * verification queue. Screens must read documents through the repository
 * (`identityDoc`), never from the raw DB, so the owner/admin access rule
 * holds no matter which backend is wired in.
 */
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Image, Text, View } from 'react-native';
import type { IdDoc } from '../types';
import { C } from '../theme';

const SIZE = 92;

/**
 * A single document side. Real uploads arrive as data URIs and render as
 * images; demo-seeded tokens render as an app-quality placeholder tile.
 */
export function DocTile({ label, uri }: { label: string; uri: string | null }) {
  if (!uri) {
    return (
      <View style={{ width: SIZE, height: SIZE, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line2, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
        <Ionicons name="add" size={22} color={C.ink3} />
        <Text style={{ fontSize: 9.5, fontWeight: '600', color: C.ink3, textAlign: 'center' }}>{label}</Text>
      </View>
    );
  }
  const isImage = uri.startsWith('data:');
  return (
    <View style={{ width: SIZE, height: SIZE, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: C.brand100, backgroundColor: C.brand50 }}>
      {isImage ? (
        <Image source={{ uri }} style={{ width: '100%', height: '100%' }} accessibilityLabel={label} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
          <Ionicons name="document-text" size={26} color={C.brand700} />
          <Text style={{ fontSize: 9, fontWeight: '700', color: C.brand700, textAlign: 'center' }}>{label} · on file</Text>
        </View>
      )}
    </View>
  );
}

/** The submitted document as an owner/admin sees it in the review queue. */
export function IdDocEvidence({ doc, names }: { doc: IdDoc; names?: { front: string; back: string } }) {
  const isIC = doc.type === 'ic';
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <DocTile label={names?.front || (isIC ? 'IC front' : 'Passport page')} uri={doc.front} />
      {isIC ? <DocTile label={names?.back || 'IC back'} uri={doc.back} /> : null}
      {!isIC ? (
        <View style={{ justifyContent: 'center' }}>
          <Text style={{ fontSize: 10.5, color: C.ink3 }}>Single page · max</Text>
        </View>
      ) : null}
    </View>
  );
}
