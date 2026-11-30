import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { PGrid } from '../../components/cards';
import { DocTile } from '../../components/iddoc';
import { TopBar } from '../../components/topbar';
import { Btn, Card, Pill } from '../../components/ui';
import { addPortfolioItem, catOf, identityDoc, removePortfolioItem, requestVerification, saveIdentityDoc, serviceOf, saveDB, updateProfile } from '../../db/core';
import { draftCaption } from '../../ai/assistant';
import { useApp } from '../../store';
import { C, R, SERIF } from '../../theme';
import type { IdDocType } from '../../types';

export default function StudioScreen() {
  const app = useApp();
  const p = app.db.profiles.find((x) => x.userId === app.user?.id);
  const [biz, setBiz] = useState(p?.displayName || '');
  const [bio, setBio] = useState(p?.bio || '');
  const [phone, setPhone] = useState(p?.phone || '');
  const [cats, setCats] = useState<Record<string, boolean>>(() => {
    const m: Record<string, boolean> = {};
    p?.categoryIds.forEach((c) => (m[c] = true));
    return m;
  });
  const [portSvc, setPortSvc] = useState('');
  const [caption, setCaption] = useState('');
  // Identity document draft (PRD-03): seeded from any already-saved evidence.
  const [docType, setDocType] = useState<IdDocType>(() => identityDoc(p?.id || '')?.type || 'ic');
  const [docFront, setDocFront] = useState(() => identityDoc(p?.id || '')?.front || '');
  const [docBack, setDocBack] = useState(() => identityDoc(p?.id || '')?.back || '');
  const u = app.user;
  if (!p || !u) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  const svcs = app.db.services.filter((s) => s.providerId === p.id && s.active);
  const port = app.db.portfolio.filter((x) => x.providerId === p.id);
  const savedDoc = identityDoc(p.id);
  const docLocked = !!savedDoc && (p.verification === 'pending' || p.verification === 'verified');

  const saveProfile = () => {
    const missing: string[] = [];
    if (!biz.trim()) missing.push('a business name');
    if (bio.trim().length < 20) missing.push('a bio (at least 20 characters)');
    if (!phone.trim()) missing.push('a phone number');
    if (!chosenCatIds().length) missing.push('at least one category');
    if (missing.length) {
      app.showToast(`Add ${missing.join(', ')} first.`);
      return;
    }
    // The repository owns all row mutation; rerenders go through `app.bump()`.
    updateProfile(p.id, {
      ...(biz.trim() ? { displayName: biz.trim() } : {}),
      bio: bio.trim(),
      phone: phone.trim(),
      ...(chosenCatIds().length ? { categoryIds: chosenCatIds() } : {}),
    });
    void saveDB();
    app.bump();
    app.showToast('Profile saved');
  };

  const chosenCatIds = () => Object.keys(cats).filter((k) => cats[k]);

  const pickDoc = async (side: 'front' | 'back') => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        app.showToast('Allow photo access to upload your document');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        base64: true,
        quality: 0.5,
        allowsEditing: false,
        exif: false,
      });
      if (res.canceled || !res.assets.length) return;
      const asset = res.assets[0];
      const uri = asset.base64 ? `data:image/jpeg;base64,${asset.base64}` : asset.uri;
      if (docType === 'passport' || side === 'front') {
        setDocFront(uri);
        if (docType === 'passport') setDocBack('');
      } else {
        setDocBack(uri);
      }
    } catch {
      app.showToast('Could not open your photo library');
    }
  };

  const switchDocType = (t: IdDocType) => {
    setDocType(t);
    if (t === 'passport') setDocBack('');
  };

  const saveDoc = () => {
    const r = saveIdentityDoc(p.id, docType, docFront, docBack);
    if (r.err) {
      app.showToast(r.err);
      return;
    }
    app.bump();
    app.showToast('Identity document saved');
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar
        back
        title="Studio"
        sub="Profile & portfolio"
        right={
          <Pressable onPress={() => router.push('/settings')} style={{ width: 38, height: 38, borderRadius: R.md, backgroundColor: C.brand50, alignItems: 'center', justifyContent: 'center', marginRight: 4 }}>
            <Ionicons name="settings-outline" size={19} color={C.brand700} />
          </Pressable>
        }
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 , width: '100%', maxWidth: 560, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
          <Card style={{ marginBottom: 14 }}>
            <FieldL required>Business / display name</FieldL>
            <TextInput style={inp} value={biz} onChangeText={setBiz} />
            <FieldL required>Bio</FieldL>
            <TextInput style={[inp, { minHeight: 70, textAlignVertical: 'top' }]} value={bio} onChangeText={setBio} placeholder="Your craft, experience, style…" placeholderTextColor={C.ink3} multiline maxLength={300} />
            <FieldL required>Phone</FieldL>
            <TextInput style={inp} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            <FieldL required>Categories</FieldL>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 12 }}>
              {app.db.categories.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setCats((s) => ({ ...s, [c.id]: !s[c.id] }))}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999, borderWidth: 1, backgroundColor: cats[c.id] ? C.brand : C.white, borderColor: cats[c.id] ? C.brand : C.line2 }}
                >
                  <Ionicons name={c.icon as keyof typeof Ionicons.glyphMap} size={12} color={cats[c.id] ? C.white : C.brand700} />
                  <Text style={{ fontSize: 12, fontWeight: '600', color: cats[c.id] ? C.white : C.ink2 }}>{c.name}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ fontSize: 12, color: C.ink3, flex: 1 }}>Verification status</Text>
              <Pill status={p.verification} />
            </View>
            <Btn label="Save profile" variant="p" block style={{ marginTop: 12 }} onPress={saveProfile} />
            <Btn
              label="✨ Check profile strength"
              variant="o"
              block
              size="sm"
              style={{ marginTop: 8 }}
              onPress={() => router.push({ pathname: '/assistant', params: { tool: 'score' } })}
            />
          </Card>

          <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', marginBottom: 10 }}>
            Identity document <Text style={{ fontSize: 12, color: C.ink3 }}>· required for verification</Text>
          </Text>
          <Card style={{ marginBottom: 12 }}>
            <Text style={{ fontSize: 12, color: C.ink3, marginBottom: 10 }}>
              Restricted evidence — visible only to you and reviewing Glamoora admins, never shown on
              your public profile.
            </Text>
            {docLocked ? (
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="lock-closed" size={13} color={C.green} />
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: C.green }}>
                    Submitted ({savedDoc!.type === 'ic' ? 'MyKad front + back' : 'Passport, 1 page'}) — locked while under review
                  </Text>
                </View>
              </View>
            ) : (
              <>
                <View style={{ flexDirection: 'row', gap: 7, marginBottom: 12 }}>
                  {(['ic', 'passport'] as const).map((t) => (
                    <Pressable
                      key={t}
                      onPress={() => switchDocType(t)}
                      style={{
                        flex: 1,
                        paddingVertical: 9,
                        borderRadius: 999,
                        borderWidth: 1,
                        alignItems: 'center',
                        backgroundColor: docType === t ? C.brand : C.white,
                        borderColor: docType === t ? C.brand : C.line2,
                      }}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: docType === t ? C.white : C.ink2 }}>
                        {t === 'ic' ? 'MyKad (IC)' : 'Passport'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 12, marginBottom: 4 }}>
                  <Pressable onPress={() => void pickDoc('front')}>
                    <DocTile size={132} label={docType === 'ic' ? 'Upload IC front' : 'Passport data page'} uri={docFront || null} />
                  </Pressable>
                  {docType === 'ic' ? (
                    <Pressable onPress={() => void pickDoc('back')}>
                      <DocTile size={132} label="Upload IC back" uri={docBack || null} />
                    </Pressable>
                  ) : (
                    <View style={{ width: 132, justifyContent: 'center' }}>
                      <Text style={{ fontSize: 11.5, color: C.ink3, textAlign: 'center' }}>
                        One page only — the data page that shows your photo and ID number.
                      </Text>
                    </View>
                  )}
                </View>
                <Btn
                  label={savedDoc ? 'Update identity document' : 'Save identity document'}
                  variant="b"
                  size="sm"
                  block
                  style={{ marginTop: 10 }}
                  onPress={saveDoc}
                />
                <Text style={{ fontSize: 10.5, color: C.ink3, marginTop: 8, lineHeight: 15 }}>
                  {docType === 'ic'
                    ? 'Malaysian applicants upload both IC sides (front and back) before requesting verification.'
                    : 'Non-Malaysian applicants upload exactly one passport page. A back image is not required.'}
                </Text>
                {p.verification === 'unverified' ? (
                  <Btn
                    label="Request verification"
                    variant="p"
                    size="sm"
                    block
                    style={{ marginTop: 10 }}
                    onPress={() => {
                      const r = requestVerification(p.id);
                      app.bump();
                      app.showToast(r.err || 'Request sent — the Glamoora team will review your studio');
                    }}
                  />
                ) : null}
              </>
            )}
          </Card>

          <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', marginBottom: 10 }}>
            Portfolio <Text style={{ fontSize: 12, color: C.ink3 }}>· {port.length} items</Text>
          </Text>
          <Card style={{ marginBottom: 12 }}>
            <FieldL>Service shown</FieldL>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
              {svcs.map((s) => (
                <Pressable key={s.id} onPress={() => setPortSvc(s.id)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, backgroundColor: portSvc === s.id ? C.brand : C.white, borderColor: portSvc === s.id ? C.brand : C.line2 }}>
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: portSvc === s.id ? C.white : C.ink2 }}>{s.name}</Text>
                </Pressable>
              ))}
              {!svcs.length ? <Text style={{ color: C.ink3, fontSize: 12 }}>Add a service first</Text> : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
              <FieldL>Caption</FieldL>
              <View style={{ flex: 1 }} />
              <Pressable
                disabled={!portSvc}
                onPress={() => {
                  const s = serviceOf(portSvc);
                  if (!s) return;
                  const done = port.filter((x) => x.serviceId === portSvc).length;
                  const { caption: text } = draftCaption({
                    serviceName: s.name,
                    categoryName: catOf(s.categoryId)?.name || 'beauty',
                    index: done,
                    studioName: p.displayName,
                  });
                  setCaption(text.slice(0, 60));
                  app.track('ai_assistant', { intent: 'draft_caption_inline' }, { providerId: p.id });
                }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: portSvc ? C.brand : C.line2, backgroundColor: C.white, opacity: portSvc ? 1 : 0.5 }}
              >
                <Ionicons name="sparkles" size={11} color={C.brand700} />
                <Text style={{ fontSize: 10.5, fontWeight: '700', color: C.brand700 }}>✨ Suggest</Text>
              </Pressable>
            </View>
            <TextInput style={inp} value={caption} onChangeText={setCaption} maxLength={60} placeholder="e.g. Volume set — soft wing" placeholderTextColor={C.ink3} />
            <Btn
              label="Add portfolio item"
              variant="b"
              size="sm"
              block
              style={{ marginTop: 10 }}
              disabled={!portSvc}
              onPress={() => {
                const s = serviceOf(portSvc);
                const artKey: Record<string, string> = { c1: 'lash', c2: 'brow', c3: 'massage', c4: 'nail', c5: 'saree', c6: 'wax', c7: 'hair' };
                addPortfolioItem(p.id, portSvc, artKey[s?.categoryId || ''] || 'spark', caption.trim());
                setCaption('');
                app.bump();
                app.showToast('Portfolio item added');
              }}
            />
          </Card>
          {port.length ? (
            <View>
              {port.map((pf) => (
                <View key={pf.id} style={{ width: '48.5%', marginRight: '2.5%', marginBottom: 10, position: 'relative' }}>
                  <PGrid items={[pf]} />
                  <Pressable
                    onPress={() => { removePortfolioItem(pf.id); app.bump(); }}
                    style={{ position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 8, backgroundColor: C.redBg, alignItems: 'center', justifyContent: 'center', zIndex: 5 }}
                  >
                    <Ionicons name="close" size={13} color={C.red} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : (
            <Card>
              <Text style={{ textAlign: 'center', color: C.ink3, fontSize: 13 }}>Show your work — portfolio items appear as styled cards.</Text>
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
const FieldL = ({ children, required }: { children: React.ReactNode; required?: boolean }) => (
  <Text style={{ fontSize: 11.5, fontWeight: '700', color: C.ink2, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6, marginTop: 10 }}>
    {children}{required ? <Text style={{ color: C.red }}> *</Text> : null}
  </Text>
);
const inp = { borderWidth: 1, borderColor: C.line2, borderRadius: R.md, backgroundColor: C.bg, padding: 11, paddingHorizontal: 13, fontSize: 14, color: C.ink } as const;
