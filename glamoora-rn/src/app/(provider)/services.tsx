import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { LocBadge } from '../../components/cards';
import { DocTile } from '../../components/iddoc';
import { pickCompressedImage } from '../../components/upload';
import { TopBar } from '../../components/topbar';
import { Btn, Card, Empty, Pill } from '../../components/ui';
import { catOf, deleteService, setServiceActive, upsertService } from '../../db/core';
import { useApp } from '../../store';
import { C, R } from '../../theme';
import { fmtRM } from '../../utils';
import type { Service } from '../../types';

export default function ServicesScreen() {
  const app = useApp();
  const p = app.db.profiles.find((x) => x.userId === app.user?.id);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  if (!p) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  const svcs = app.db.services.filter((s) => s.providerId === p.id);
  const editing = svcs.find((s) => s.id === editingId) || null;
  const catOpts = p.categoryIds.map((id) => catOf(id)).filter(Boolean);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar back title="Services" sub={svcs.length + ' services · ' + svcs.filter((s) => s.active).length + ' active'} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 , width: '100%', maxWidth: 560, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
          {adding || editing ? (
            <ServiceForm key={editing?.id || 'new'} existing={editing} catOpts={catOpts.map((c) => c!.id)} onDone={() => { setAdding(false); setEditingId(null); }} />
          ) : (
            <Btn label="Add service" variant="b" block icon="add" onPress={() => setAdding(true)} />
          )}
          <Card flush style={{ marginTop: adding || editing ? 12 : 0 }}>
            {svcs.length ? (
              svcs.map((s) => (
                <View key={s.id} style={{ borderBottomWidth: 1, borderBottomColor: C.line, padding: 13, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <View style={{ width: 48, height: 48, borderRadius: R.md, overflow: 'hidden', backgroundColor: C.brand50, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    {s.photo ? (
                      <Image source={{ uri: s.photo }} style={{ width: '100%', height: '100%' }} />
                    ) : (
                      <Ionicons name="pricetag-outline" size={20} color={C.brand700} />
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ fontSize: 14, color: C.ink, fontWeight: '700' }} numberOfLines={1}>{s.name}</Text>
                      {!s.active ? <Pill status="cancelled" label="inactive" /> : null}
                    </View>
                    <Text style={{ fontSize: 12, color: C.ink3, marginTop: 2 }}>{fmtRM(s.price)} · {s.duration} min</Text>
                    <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                      <LocBadge t={s.locationType} />
                      <View style={{ backgroundColor: C.white, borderWidth: 1, borderColor: C.line2, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2.5 }}>
                        <Text style={{ fontSize: 10.5, color: C.ink2, fontWeight: '500' }}>{catOf(s.categoryId)?.name}</Text>
                      </View>
                    </View>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 8 }}>
                    <SwitchRowInline on={s.active} onToggle={(v) => { setServiceActive(s.id, v); app.bump(); }} />
                    <View style={{ flexDirection: 'row', gap: 5 }}>
                      <Btn label="Edit" variant="o" size="xs" onPress={() => { setEditingId(s.id); setAdding(false); }} />
                      <Btn
                        label="✨"
                        variant="o"
                        size="xs"
                        onPress={() => router.push({ pathname: '/assistant', params: { tool: 'describe', svc: s.id } })}
                      />
                      {!s.active ? <Btn label="Delete" variant="d" size="xs" onPress={() => { deleteService(s.id); app.bump(); }} /> : null}
                    </View>
                  </View>
                </View>
              ))
            ) : (
              <Empty icon="pricetag-outline" title="No services yet" text="Add your first service so customers can book you." action="Add service" onAction={() => setAdding(true)} />
            )}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function SwitchRowInline({ on, onToggle }: { on: boolean; onToggle: (v: boolean) => void }) {
  return (
    <Pressable
      onPress={() => onToggle(!on)}
      style={{ width: 42, height: 25, borderRadius: 999, backgroundColor: on ? C.green : C.line2, justifyContent: 'center', paddingHorizontal: 3 }}
    >
      <View style={{ width: 19, height: 19, borderRadius: 9.5, backgroundColor: C.white, transform: [{ translateX: on ? 17 : 0 }], boxShadow: '0 1px 2px rgba(0,0,0,0.22)' }} />
    </Pressable>
  );
}

function ServiceForm({ existing, catOpts, onDone }: { existing: Service | null; catOpts: string[]; onDone: () => void }) {
  const app = useApp();
  const p = app.db.profiles.find((x) => x.userId === app.user?.id)!;
  const [name, setName] = useState(existing?.name || '');
  const [cat, setCat] = useState(existing?.categoryId || catOpts[0] || 'c1');
  const [price, setPrice] = useState(existing ? String(existing.price) : '');
  const [dur, setDur] = useState(existing?.duration || 60);
  const [loc, setLoc] = useState<Service['locationType']>(existing?.locationType || 'provider');
  const [desc, setDesc] = useState(existing?.desc || '');
  const [photo, setPhoto] = useState(existing?.photo || '');
  const [err, setErr] = useState<string | null>(null);

  const pickPhoto = async () => {
    const r = await pickCompressedImage();
    if (!r.ok) {
      if (r.reason !== 'cancelled') {
        setErr(r.reason === 'denied' ? 'Allow photo access to upload a service photo' : 'Could not open your photo library');
      }
      return;
    }
    setErr(null);
    setPhoto(r.uri);
  };

  const save = () => {
    const pr = parseFloat(price);
    if (name.trim().length < 2 || !(pr > 0)) {
      setErr('Give the service a name and a price.');
      return;
    }
    if (!photo) {
      setErr('Upload a photo of this service.');
      return;
    }
    upsertService({ id: existing?.id, providerId: p.id, name: name.trim(), categoryId: cat, price: pr, duration: dur, locationType: loc, desc: desc.trim(), photo });
    app.bump();
    app.showToast(existing ? 'Service updated' : 'Service added — customers can now book it');
    onDone();
  };

  return (
    <Card style={{ marginBottom: 12, borderColor: C.brand100 }}>
      <FieldL>Service name</FieldL>
      <TextInput style={inp} value={name} onChangeText={setName} placeholder="e.g. Classic Lash Set" placeholderTextColor={C.ink3} />
      <FieldL>Category</FieldL>
      <PickRow value={cat} options={catOpts.map((id) => ({ v: id, label: catOf(id)?.name || id }))} onChange={setCat} />
      <View style={{ flexDirection: 'row', gap: 10, zIndex: 5 }}>
        <View style={{ flex: 1 }}>
          <FieldL>Price (RM)</FieldL>
          <TextInput style={inp} value={price} onChangeText={setPrice} placeholder="0" placeholderTextColor={C.ink3} keyboardType="numeric" />
        </View>
        <View style={{ flex: 1 }}>
          <FieldL>Duration</FieldL>
          <PickRow value={String(dur)} options={[15, 30, 45, 60, 90, 120, 150, 180].map((d) => ({ v: String(d), label: d + ' min' }))} onChange={(v) => setDur(parseInt(v))} />
        </View>
      </View>
      <FieldL>Where is this done?</FieldL>
      <PickRow
        value={loc}
        options={[
          { v: 'provider', label: 'At my studio' },
          { v: 'customer', label: 'At the customer location' },
          { v: 'both', label: 'Either' },
        ]}
        onChange={(v) => setLoc(v as Service['locationType'])}
      />
      <FieldL>Description</FieldL>
      <TextInput style={[inp, { minHeight: 64, textAlignVertical: 'top' }]} value={desc} onChangeText={setDesc} placeholder="What is included, results, aftercare…" placeholderTextColor={C.ink3} multiline />
      <FieldL required>Service photo</FieldL>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {photo ? (
          <View style={{ position: 'relative' }}>
            <DocTile label="Selected" uri={photo} size={88} />
            <Pressable
              onPress={() => setPhoto('')}
              accessibilityLabel="Remove service photo"
              style={{ position: 'absolute', top: -7, right: -7, width: 22, height: 22, borderRadius: 11, backgroundColor: C.white, borderWidth: 1, borderColor: C.line2, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="close" size={12} color={C.red} />
            </Pressable>
          </View>
        ) : (
          <DocTile label="No photo yet" uri={null} size={88} />
        )}
        <View style={{ flex: 1 }}>
          <Btn label="Upload photo" variant="o" size="sm" icon="cloud-upload-outline" onPress={() => void pickPhoto()} />
          <Text style={{ fontSize: 11, color: C.ink3, marginTop: 6, lineHeight: 15 }}>
            A clear photo of your work — shown on your services and cards.
          </Text>
        </View>
      </View>
      {err ? (
        <View style={{ backgroundColor: C.redBg, borderRadius: R.md, padding: 10, marginTop: 12 }}>
          <Text style={{ color: C.red, fontSize: 13 }}>{err}</Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
        <Btn label={existing ? 'Save changes' : 'Add service'} variant="p" size="sm" block onPress={save} />
        <Btn label="Cancel" variant="o" size="sm" onPress={onDone} />
      </View>
    </Card>
  );
}
function FieldL({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return <Text style={{ fontSize: 11.5, fontWeight: '700', color: C.ink2, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6, marginTop: 10 }}>{children}{required ? <Text style={{ color: C.red }}> *</Text> : null}</Text>;
}
const inp = { borderWidth: 1, borderColor: C.line2, borderRadius: R.md, backgroundColor: C.bg, padding: 11, paddingHorizontal: 13, fontSize: 14, color: C.ink } as const;
function PickRow({ value, options, onChange }: { value: string; options: { v: string; label: string }[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.v === value)?.label || value;
  return (
    <View style={{ position: 'relative', zIndex: open ? 60 : 1 }}>
      <Pressable onPress={() => setOpen((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: open ? C.brand : C.line2, borderRadius: R.md, backgroundColor: C.bg, padding: 11, paddingHorizontal: 13 }}>
        <Text style={{ fontSize: 14, color: C.ink }}>{cur}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={15} color={C.ink3} />
      </Pressable>
      {open ? (
        <View style={{ position: 'absolute', top: 46, left: 0, right: 0, backgroundColor: C.white, borderRadius: R.md, borderWidth: 1, borderColor: C.line2, zIndex: 60, elevation: 60, maxHeight: 200, boxShadow: '0 14px 30px -12px rgba(28,24,21,0.38)' }}>
          <ScrollView>
            {options.map((o) => (
              <Pressable key={o.v} onPress={() => { onChange(o.v); setOpen(false); }} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <Text style={{ flex: 1, fontSize: 13.5, color: o.v === value ? C.brand700 : C.ink, fontWeight: o.v === value ? '700' : '400' }}>{o.label}</Text>
                {o.v === value ? <Ionicons name="checkmark" size={14} color={C.brand700} /> : null}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}
