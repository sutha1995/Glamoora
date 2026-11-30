/**
 * Shared area-picker sheet: a small anchored dropdown listing the demo areas
 * with the distance from the customer's current position. Picking one moves
 * the customer's location, which re-centres "near me" everywhere.
 */
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { saveDB } from '../db/core';
import { AREAS } from '../data/seed';
import { useApp } from '../store';
import { C, R } from '../theme';
import { haversine } from '../utils';

export function AreaSheet({ onClose, top, right = 16 }: { onClose: () => void; top: number; right?: number }) {
  const app = useApp();
  const u = app.user;
  if (!u) return null;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(28,24,21,0.35)' }} onPress={onClose}>
        <View style={{ position: 'absolute', top, right, width: 252, backgroundColor: C.white, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 6, boxShadow: '0 10px 24px -12px rgba(28,24,21,0.28)' }}>
        {AREAS.map((a) => {
          const d = haversine(u.lat, u.lng, a.lat, a.lng);
          return (
            <Pressable
              key={a.name}
              onPress={() => {
                u.area = a.name;
                u.lat = a.lat;
                u.lng = a.lng;
                void saveDB();
                app.bump();
                onClose();
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 10 }}
            >
              <Ionicons name="location-outline" size={15} color={C.brand700} />
              <Text style={{ flex: 1, fontSize: 13, color: C.ink }}>{a.name}</Text>
              <Text style={{ fontSize: 11, color: C.ink3 }}>{d < 0.05 ? 'current' : d.toFixed(1) + ' km'}</Text>
            </Pressable>
          );
        })}
        </View>
      </Pressable>
    </Modal>
  );
}
