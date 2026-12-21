import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { PGrid } from '../../components/cards';
import { DocTile } from '../../components/iddoc';
import { pickCompressedImage } from '../../components/upload';
import { TopBar } from '../../components/topbar';
import { PayoutAccountForm } from '../../components/payouts';
import { Btn, Card, Pill } from '../../components/ui';
import {
  addPortfolioItem,
  catOf,
  getApplication,
  getTravelProfile,
  identityDoc,
  listCredentialEvidence,
  removePortfolioItem,
  requestVerification,
  saveApplicationDraft,
  saveCredentialEvidence,
  saveIdentityDoc,
  saveDB,
  saveTravelProfile,
  submitApplication,
  updateCredentialEvidence,
  updateProfile,
} from '../../db/core';
import { MALAYSIAN_STATES } from '../../data/geo';
import { AREAS } from '../../data/seed';
import { draftCaption } from '../../ai/assistant';
import { useApp } from '../../store';
import { C, R, SERIF } from '../../theme';
import type { CredentialEvidence, IdDocType } from '../../types';
import { haversine } from '../../utils';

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
  const [portCat, setPortCat] = useState('');
  const [portPhoto, setPortPhoto] = useState('');
  const [caption, setCaption] = useState('');
  // Identity document draft (PRD-03): seeded from any already-saved evidence.
  const [docType, setDocType] = useState<IdDocType>(() => identityDoc(p?.id || '')?.type || 'ic');
  const [docFront, setDocFront] = useState(() => identityDoc(p?.id || '')?.front || '');
  const [docBack, setDocBack] = useState(() => identityDoc(p?.id || '')?.back || '');
  // Certification evidence draft (ARD-PRO-02) — what admins check in the queue.
  const [editingCertId, setEditingCertId] = useState<string | null>(null);
  const [certType, setCertType] = useState('');
  const [certAuthority, setCertAuthority] = useState('');
  const [certRef, setCertRef] = useState('');
  const [certExpiry, setCertExpiry] = useState('');
  const [certFiles, setCertFiles] = useState<string[]>([]);
  const u = app.user;
  if (!p || !u) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  const svcs = app.db.services.filter((s) => s.providerId === p.id && s.active);
  const port = app.db.portfolio.filter((x) => x.providerId === p.id);
  const savedDoc = identityDoc(p.id);
  const docLocked = !!savedDoc && (p.verification === 'pending' || p.verification === 'verified');
  const activeHours = app.db.availability.filter((a) => a.providerId === p.id && a.active).length;
  const verificationSteps = [
    { ok: !!p.displayName.trim() && p.bio.trim().length >= 20 && !!p.phone.trim() && p.categoryIds.length > 0, label: 'Complete your profile details above' },
    { ok: svcs.length > 0, label: 'Add at least one active service', action: 'Add service' as const, to: '/services' as const },
    { ok: activeHours > 0, label: 'Set your weekly hours', action: 'Set hours' as const, to: '/hours' as const },
    { ok: !!savedDoc && (savedDoc.type !== 'ic' || !!savedDoc.back), label: 'Upload your identity document below' },
  ];

  const saveProfile = () => {
    const missing: string[] = [];
    if (!biz.trim()) missing.push('your full name, nickname or username');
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
  const setHasMassageChair = (value: boolean) => {
    updateProfile(p.id, { hasMassageChair: value });
    app.bump();
    app.showToast(value ? 'Massage chair marked available' : 'Massage chair marked unavailable');
  };

  const pickDoc = async (side: 'front' | 'back') => {
    const r = await pickCompressedImage();
    if (!r.ok) {
      if (r.reason !== 'cancelled') {
        app.showToast(r.reason === 'denied' ? 'Allow photo access to upload your document' : 'Could not open your photo library');
      }
      return;
    }
    if (docType === 'passport' || side === 'front') {
      setDocFront(r.uri);
      if (docType === 'passport') setDocBack('');
    } else {
      setDocBack(r.uri);
    }
  };

  const switchDocType = (t: IdDocType) => {
    setDocType(t);
    if (t === 'passport') setDocBack('');
  };

  const saveDoc = async () => {
    const r = await saveIdentityDoc(p.id, docType, docFront, docBack);
    if (r.err) {
      app.showToast(r.err);
      return;
    }
    app.bump();
    app.showToast('Identity document saved');
  };

  const appData = getApplication(p.id);
  const creds = appData ? listCredentialEvidence(appData.id) : [];
  const canManageCerts = !!appData;
  const canSubmitApp = !!appData && (appData.status === 'draft' || appData.status === 'changes_requested');

  const pickPhoto = async () => {
    const r = await pickCompressedImage({ square: true });
    if (!r.ok) {
      if (r.reason !== 'cancelled') {
        app.showToast(r.reason === 'denied' ? 'Allow photo access to upload your picture' : 'Could not open your photo library');
      }
      return;
    }
    updateProfile(p.id, { photo: r.uri });
    app.bump();
    app.showToast('Profile photo updated');
  };

  const removePhoto = () => {
    updateProfile(p.id, { photo: '' });
    app.bump();
    app.showToast('Photo removed');
  };

  const pickPortPhoto = async () => {
    const r = await pickCompressedImage();
    if (!r.ok) {
      if (r.reason !== 'cancelled') {
        app.showToast(r.reason === 'denied' ? 'Allow photo access to upload your work' : 'Could not open your photo library');
      }
      return;
    }
    setPortPhoto(r.uri);
  };

  /** First active service in the chosen category — keeps the item linked to a
      bookable service where one exists; 'Other' work carries no service link. */
  const portSvcFor = (cat: string): string => {
    if (cat === 'other') return '';
    return svcs.find((x) => x.categoryId === cat)?.id || '';
  };

  const startApp = async () => {
    const r = await saveApplicationDraft(p.id);
    if (r.err) {
      app.showToast(r.err);
      return;
    }
    app.bump();
  };

  const pickCert = async () => {
    const r = await pickCompressedImage();
    if (!r.ok) {
      if (r.reason !== 'cancelled') {
        app.showToast(r.reason === 'denied' ? 'Allow photo access to upload your certificate' : 'Could not open your photo library');
      }
      return;
    }
    setCertFiles((f) => (f.includes(r.uri) ? f : [...f, r.uri]));
  };

  const resetCertForm = () => {
    setEditingCertId(null);
    setCertType('');
    setCertAuthority('');
    setCertRef('');
    setCertExpiry('');
    setCertFiles([]);
  };

  const startEditCert = (c: CredentialEvidence) => {
    setEditingCertId(c.id);
    setCertType(c.type);
    setCertAuthority(c.issuingAuthority);
    setCertRef(c.referenceNumber);
    setCertExpiry(c.expiresAt || '');
    setCertFiles(c.files);
  };

  const saveCert = async () => {
    if (!appData) return;
    const input = {
      type: certType,
      issuingAuthority: certAuthority,
      referenceNumber: certRef,
      expiresAt: certExpiry.trim() || null,
      files: certFiles,
    };
    const r = editingCertId
      ? await updateCredentialEvidence(p.id, editingCertId, input)
      : await saveCredentialEvidence(p.id, input);
    if (r.err) {
      app.showToast(r.err);
      return;
    }
    const wasEditing = !!editingCertId;
    resetCertForm();
    app.bump();
    app.showToast(
      wasEditing
        ? r.value?.reviewStatus === 'pending'
          ? 'Certification updated — awaiting admin check'
          : 'Certification saved'
        : 'Certification attached — add another if you have more'
    );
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
            <FieldL required>Full name, nickname or username</FieldL>
            <TextInput style={inp} value={biz} onChangeText={setBiz} placeholder="e.g. Aina Faridah, Aina or @ainalash" placeholderTextColor={C.ink3} />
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
            <FieldL>Massage chair</FieldL>
            <Text style={{ fontSize: 12, color: C.ink3, marginBottom: 8, lineHeight: 17 }}>
              Let customers know whether your studio has a massage chair available.
            </Text>
            <View style={{ flexDirection: 'row', backgroundColor: C.brand100, borderRadius: R.md, padding: 3, gap: 3, marginBottom: 12 }}>
              {([{ value: true, label: 'Yes, available' }, { value: false, label: 'No chair' }] as const).map((o) => {
                const on = p.hasMassageChair === o.value;
                return (
                  <Pressable
                    key={String(o.value)}
                    onPress={() => setHasMassageChair(o.value)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 9, borderRadius: 9, backgroundColor: on ? C.white : 'transparent' }}
                  >
                    <Ionicons name={o.value ? 'bed-outline' : 'close-circle-outline'} size={14} color={on ? C.brand700 : C.ink3} />
                    <Text style={{ color: on ? C.ink : C.ink2, fontWeight: '600', fontSize: 12.5 }}>{o.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <FieldL>Profile photo</FieldL>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Pressable onPress={() => void pickPhoto()} accessibilityLabel="Change profile photo">
                {p.photo ? (
                  <Image source={{ uri: p.photo }} style={{ width: 64, height: 64, borderRadius: 32 }} />
                ) : (
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: C.brand50, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="person" size={26} color={C.brand700} />
                  </View>
                )}
              </Pressable>
              <View style={{ flex: 1 }}>
                <Btn label={p.photo ? 'Change photo' : 'Upload photo'} variant="o" size="sm" icon="cloud-upload-outline" onPress={() => void pickPhoto()} />
                {p.photo ? (
                  <Btn label="Remove" variant="d" size="xs" style={{ marginTop: 6, alignSelf: 'flex-start' }} onPress={removePhoto} />
                ) : null}
              </View>
            </View>
            <Text style={{ fontSize: 11, color: C.ink3, marginTop: 6, lineHeight: 15 }}>
              A clear, professional portrait. Shown on your profile and cards; saved instantly.
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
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

          <PayoutAccountForm providerId={p.id} style={{ marginBottom: 14 }} />

          {p.verification === 'unverified' && verificationSteps.some((s) => !s.ok) ? (
            <>
              <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', marginBottom: 10 }}>
                Before you request verification
              </Text>
              <Card style={{ marginBottom: 12 }}>
                <Text style={{ fontSize: 12, color: C.ink3, marginBottom: 8, lineHeight: 17 }}>
                  The Glamoora team checks these before granting the verified badge. You can also reach
                  Services and Hours from the tabs at the bottom.
                </Text>
                {verificationSteps.map((step, i) => (
                  <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 7, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: C.line }}>
                    <View style={{ width: 20, height: 20, borderRadius: 7, backgroundColor: step.ok ? C.greenBg : C.amberBg, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name={step.ok ? 'checkmark' : 'close'} size={12} color={step.ok ? C.green : C.amber} />
                    </View>
                    <Text style={{ flex: 1, fontSize: 12.5, color: C.ink2 }}>{step.label}</Text>
                    {!step.ok && 'to' in step && step.to ? (
                      <Btn label={step.action!} variant="o" size="xs" onPress={() => router.push(step.to!)} />
                    ) : null}
                  </View>
                ))}
              </Card>
            </>
          ) : null}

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
                    onPress={async () => {
                      const r = await requestVerification(p.id);
                      app.bump();
                      app.showToast(r.err || 'Request sent — the Glamoora team will review your studio');
                    }}
                  />
                ) : null}
              </>
            )}
          </Card>

          <ProviderCoverage />

          <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', marginBottom: 10 }}>
            Certifications <Text style={{ fontSize: 12, color: C.ink3 }}>· {creds.length} attached</Text>
          </Text>
          <Card style={{ marginBottom: 12 }}>
            {!appData ? (
              <>
                <Text style={{ fontSize: 12, color: C.ink3, marginBottom: 10, lineHeight: 18 }}>
                  Certificates, licences and training records. Start your specialist application to
                  attach them — the Glamoora team reviews everything here before the verified badge is
                  granted.
                </Text>
                <Btn label="Start application" variant="b" size="sm" onPress={startApp} />
              </>
            ) : (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <Pill status={APP_PILL[appData.status].pill} label={APP_PILL[appData.status].label} />
                  <Text style={{ flex: 1, fontSize: 11.5, color: C.ink3 }} numberOfLines={2}>
                    {canSubmitApp ? 'Attach documents, then submit for review.' : 'You can update certifications — changes are rechecked by an admin.'}
                  </Text>
                </View>
                {creds.map((c) => (
                  <View key={c.id} style={{ paddingVertical: 9, borderTopWidth: 1, borderTopColor: C.line }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 13, color: C.ink, fontWeight: '700' }} numberOfLines={1}>{c.type}</Text>
                        <Text style={{ fontSize: 11.5, color: C.ink3 }} numberOfLines={1}>
                          {[c.issuingAuthority, c.referenceNumber, c.expiresAt ? 'exp ' + c.expiresAt : null].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                      <Pill status={CRED_PILL[c.reviewStatus].pill} label={CRED_PILL[c.reviewStatus].label} />
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                      {c.files.map((uri, i) => (
                        <DocTile key={i} label={(c.type || 'Document') + (c.files.length > 1 ? ' · ' + (i + 1) : '')} uri={uri} size={52} />
                      ))}
                    </View>
                    <Btn
                      label={editingCertId === c.id ? 'Cancel edit' : 'Edit certification'}
                      variant="o"
                      size="xs"
                      icon={editingCertId === c.id ? 'close-outline' : 'create-outline'}
                      style={{ marginTop: 8, alignSelf: 'flex-start' }}
                      onPress={() => (editingCertId === c.id ? resetCertForm() : startEditCert(c))}
                    />
                  </View>
                ))}
                {canManageCerts ? (
                  <>
                    <View style={{ marginTop: creds.length ? 12 : 4, marginBottom: 10, paddingTop: creds.length ? 12 : 0, borderTopWidth: creds.length ? 1 : 0, borderTopColor: C.line }}>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: C.ink }}>
                        {editingCertId ? 'Edit certification' : creds.length ? 'Add another certification' : 'Add a certification'}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 3, lineHeight: 16 }}>
                        {editingCertId
                          ? 'Update the details or scans and save. Changed certifications return to awaiting admin check.'
                          : 'Each licence, certificate or training record is saved separately — attach as many as you hold. Updates are rechecked by an admin.'}
                      </Text>
                    </View>
                    <FieldL required>Certificate name</FieldL>
                    <TextInput style={inp} value={certType} onChangeText={setCertType} placeholder="Name the certificate you obtained, e.g. Lash technician certificate" placeholderTextColor={C.ink3} />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <FieldL>Issuing authority</FieldL>
                        <TextInput style={inp} value={certAuthority} onChangeText={setCertAuthority} placeholder="e.g. JKM Malaysia" placeholderTextColor={C.ink3} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <FieldL>Reference no.</FieldL>
                        <TextInput style={inp} value={certRef} onChangeText={setCertRef} placeholder="e.g. LASH-2018-4471" placeholderTextColor={C.ink3} />
                      </View>
                    </View>
                    <FieldL>Expiry (optional)</FieldL>
                    <TextInput style={inp} value={certExpiry} onChangeText={setCertExpiry} placeholder="YYYY-MM-DD" placeholderTextColor={C.ink3} autoCapitalize="none" />
                    <FieldL required>Document scans (up to 4)</FieldL>
                    {certFiles.length ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 4 }}>
                        {certFiles.map((uri, i) => (
                          <View key={i} style={{ position: 'relative' }}>
                            <DocTile label={'Scan ' + (i + 1)} uri={uri} size={88} />
                            <Pressable
                              onPress={() => setCertFiles((f) => f.filter((_, j) => j !== i))}
                              accessibilityLabel={'Remove scan ' + (i + 1)}
                              style={{ position: 'absolute', top: -7, right: -7, width: 22, height: 22, borderRadius: 11, backgroundColor: C.white, borderWidth: 1, borderColor: C.line2, alignItems: 'center', justifyContent: 'center' }}
                            >
                              <Ionicons name="close" size={12} color={C.red} />
                            </Pressable>
                          </View>
                        ))}
                      </View>
                    ) : (
                      <DocTile label="No scan yet" uri={null} size={88} />
                    )}
                    <Btn label="Upload document" variant="o" size="sm" icon="cloud-upload-outline" style={{ marginTop: 8, alignSelf: 'flex-start' }} onPress={() => void pickCert()} />
                    <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 8, lineHeight: 16 }}>
                      Add several scans of the same certificate (front, back, full page). To add a
                      different certificate, save this one and attach the next. Clear photos or scans
                      only — visible to you and reviewing Glamoora admins, never to customers.
                    </Text>
                    <Btn
                      label={editingCertId ? 'Save certification changes' : creds.length ? 'Add another certification' : 'Attach certification'}
                      variant="b"
                      size="sm"
                      block
                      disabled={!certType.trim() || !certFiles.length}
                      style={{ marginTop: 10 }}
                      onPress={saveCert}
                    />
                    {editingCertId ? (
                      <Btn
                        label="Cancel edit"
                        variant="o"
                        size="sm"
                        block
                        style={{ marginTop: 8 }}
                        onPress={resetCertForm}
                      />
                    ) : null}
                    {canSubmitApp ? (
                      <Btn
                        label="Submit application for review"
                        variant="p"
                        size="sm"
                        block
                        style={{ marginTop: 8 }}
                        onPress={async () => {
                          const r = await submitApplication(appData.id);
                          app.showToast(r.err || 'Application submitted — the Glamoora team will review it');
                          app.bump();
                        }}
                      />
                    ) : null}
                  </>
                ) : null}
              </>
            )}
          </Card>

          <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', marginBottom: 10 }}>
            Portfolio <Text style={{ fontSize: 12, color: C.ink3 }}>· {port.length} items</Text>
          </Text>
          <Card style={{ marginBottom: 12 }}>
            <FieldL required>What is this work for?</FieldL>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
              {[...p.categoryIds.map((cid) => ({ key: cid, label: catOf(cid)?.name || cid })), { key: 'other', label: 'Others' }].map((o) => (
                <Pressable key={o.key} onPress={() => setPortCat(portCat === o.key ? '' : o.key)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, backgroundColor: portCat === o.key ? C.brand : C.white, borderColor: portCat === o.key ? C.brand : C.line2 }}>
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: portCat === o.key ? C.white : C.ink2 }}>{o.label}</Text>
                </Pressable>
              ))}
            </View>
            <FieldL required>Work photo</FieldL>
            {portPhoto ? (
              <View style={{ position: 'relative', alignSelf: 'flex-start' }}>
                <DocTile label="Selected" uri={portPhoto} size={96} />
                <Pressable
                  onPress={() => setPortPhoto('')}
                  accessibilityLabel="Remove selected photo"
                  style={{ position: 'absolute', top: -7, right: -7, width: 22, height: 22, borderRadius: 11, backgroundColor: C.white, borderWidth: 1, borderColor: C.line2, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Ionicons name="close" size={12} color={C.red} />
                </Pressable>
              </View>
            ) : (
              <DocTile label="No photo yet" uri={null} size={96} />
            )}
            <Btn label="Upload image" variant="o" size="sm" icon="cloud-upload-outline" style={{ marginTop: 8, alignSelf: 'flex-start' }} onPress={() => void pickPortPhoto()} />
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
              <FieldL>Caption</FieldL>
              <View style={{ flex: 1 }} />
              <Pressable
                disabled={!portCat}
                onPress={() => {
                  const s = svcs.find((x) => x.categoryId === portCat);
                  const done = port.filter((x) => (portCat === 'other' ? !x.serviceId : x.serviceId === s?.id)).length;
                  const { caption: text } = draftCaption({
                    serviceName: s?.name || 'Featured work',
                    categoryName: catOf(portCat)?.name || 'beauty',
                    index: done,
                    studioName: p.displayName,
                  });
                  setCaption(text.slice(0, 60));
                  app.track('ai_assistant', { intent: 'draft_caption_inline' }, { providerId: p.id });
                }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: portCat ? C.brand : C.line2, backgroundColor: C.white, opacity: portCat ? 1 : 0.5 }}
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
              disabled={!portCat || !portPhoto}
              onPress={() => {
                const artKey: Record<string, string> = { c1: 'lash', c2: 'brow', c3: 'massage', c4: 'nail', c5: 'saree', c6: 'wax', c7: 'hair', other: 'spark' };
                addPortfolioItem(p.id, portSvcFor(portCat), artKey[portCat] || 'spark', caption.trim(), portPhoto);
                setPortCat('');
                setPortPhoto('');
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
const lbl = { fontSize: 11, fontWeight: '600' as const, color: C.ink3, textTransform: 'uppercase' as const, letterSpacing: 0.7, marginBottom: 6, marginTop: 10 };

/** Dropdown with an overlay panel — lifts itself above later siblings while open. */
function CoverDrop({ label, open, onToggle, children }: { label: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <View style={{ position: 'relative', zIndex: open ? 60 : 1, marginBottom: 8 }}>
      <Pressable onPress={onToggle} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: open ? C.brand : C.line2, borderRadius: R.md, backgroundColor: C.bg, padding: 11, paddingHorizontal: 13 }}>
        <Text style={{ fontSize: 13.5, color: C.ink }}>{label}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={15} color={C.ink3} />
      </Pressable>
      {open ? (
        <View style={{ position: 'absolute', top: 46, left: 0, right: 0, backgroundColor: C.white, borderRadius: R.md, borderWidth: 1, borderColor: C.line2, zIndex: 60, elevation: 60, maxHeight: 210, boxShadow: '0 14px 30px -12px rgba(28,24,21,0.38)' }}>
          <ScrollView>{children}</ScrollView>
        </View>
      ) : null}
    </View>
  );
}
const dropRow = { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line } as const;

/** Service coverage (TDD §5): where the studio is based (typed address or
    live GPS), the states and cities it services, and the travel radius. */
function ProviderCoverage() {
  const app = useApp();
  const p = app.db.profiles.find((x) => x.userId === app.user?.id);
  const tp = p ? getTravelProfile(p.id) : undefined;
  const [cov, setCov] = useState<string[]>(() => tp?.coverageAreas || []);
  const [mobile, setMobile] = useState(!!tp?.mobileEnabled);
  const [radius, setRadius] = useState(tp?.radiusKm || 10);
  // Travel cost policy (ARD-TRAVEL-01): free km then a per-km rate.
  const [freeKm, setFreeKm] = useState(tp?.surchargePolicy ? String(tp.surchargePolicy.freeKm) : '5');
  const [perKmRate, setPerKmRate] = useState(tp?.surchargePolicy ? String(tp.surchargePolicy.perKmRate) : '1.50');
  const [covState, setCovState] = useState(MALAYSIAN_STATES[0].name);
  const [openState, setOpenState] = useState(false);
  const [openAdd, setOpenAdd] = useState(false);
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('');
  const [postcode, setPostcode] = useState('');
  const [stateSel, setStateSel] = useState('Kuala Lumpur');
  const [openBaseState, setOpenBaseState] = useState(false);
  const [openBaseCity, setOpenBaseCity] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!p) return null;

  const chip = (on: boolean) => ({ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, backgroundColor: on ? C.brand : C.white, borderColor: on ? C.brand : C.line2 }) as const;
  const chipText = (on: boolean) => ({ fontSize: 11.5, fontWeight: '600' as const, color: on ? C.white : C.ink2 });

  const saveBase = () => {
    setErr(null);
    if (!street.trim()) {
      setErr('Type your base address, or use your live location.');
      return;
    }
    if (postcode.trim() && !/^\d{5}$/.test(postcode.trim())) {
      setErr('Postcode must be 5 digits, e.g. 56000.');
      return;
    }
    const cap = MALAYSIAN_STATES.find((s) => s.name === stateSel);
    const area = city ? AREAS.find((a) => a.name.split(',')[0].toLowerCase() === city.toLowerCase()) : undefined;
    const cityLine = [postcode.trim(), city.trim()].filter(Boolean).join(' ');
    updateProfile(p.id, {
      addr: [street.trim(), cityLine, stateSel].filter(Boolean).join(', '),
      ...(area ? { lat: area.lat, lng: area.lng } : cap ? { lat: cap.lat, lng: cap.lng } : {}),
    });
    setStreet('');
    setCity('');
    setPostcode('');
    app.bump();
    app.showToast('Base location updated');
  };

  const runLive = async () => {
    setErr(null);
    setBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setErr('Location permission is off — type your base address instead.');
        setBusy(false);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const { latitude, longitude } = pos.coords;
      let addr = '';
      try {
        const places = await Location.reverseGeocodeAsync({ latitude, longitude });
        const g = places[0];
        if (g) {
          const streetLine = [g.streetNumber, g.street].filter(Boolean).join(' ') || g.name || '';
          const place = [g.district, g.city || g.subregion || g.region]
            .filter((x, i, arr): x is string => !!x && arr.indexOf(x) === i)
            .join(', ');
          const cityLine = [g.postalCode, place].filter(Boolean).join(' ');
          addr = [streetLine, cityLine].filter(Boolean).join(', ');
        }
      } catch {
        // Reverse geocoding is unavailable on web; fall back to the nearest known area.
      }
      if (!addr) {
        const nearest = AREAS.reduce((best, a) => {
          const d = haversine(latitude, longitude, a.lat, a.lng);
          return d < best.d ? { a, d } : best;
        }, { a: AREAS[0], d: Infinity });
        if (nearest.d <= 40) addr = nearest.a.name;
      }
      updateProfile(p.id, { lat: latitude, lng: longitude, ...(addr ? { addr } : {}) });
      app.bump();
      app.showToast(addr ? 'Base set to your live location' : 'Base coordinates updated — add your address/postcode');
    } catch {
      setErr('Could not read your location — type your base address instead.');
    }
    setBusy(false);
  };

  /** Demo limits: at most 3 entire states and 9 cities in total. */
  const toggleState = (s: string) => {
    setErr(null);
    if (cov.includes(s)) {
      setCov(cov.filter((x) => x !== s));
      return;
    }
    const kept = cov.filter((x) => !x.endsWith(', ' + s));
    if (kept.filter((x) => !x.includes(', ')).length >= 3) {
      setErr('Limit: up to 3 states for now.');
      return;
    }
    setCov([...kept, s]);
  };
  const toggleCity = (cty: string, s: string) => {
    setErr(null);
    const key = `${cty}, ${s}`;
    if (cov.includes(key)) {
      setCov(cov.filter((x) => x !== key));
      return;
    }
    if (cov.filter((x) => x.includes(', ')).length >= 9) {
      setErr('Limit: up to 9 cities in total for now.');
      return;
    }
    setCov([...cov.filter((x) => x !== s), key]);
  };

  const saveCoverage = async () => {
    setErr(null);
    const fk = parseFloat(freeKm);
    const rate = parseFloat(perKmRate);
    if (mobile && (!isFinite(fk) || fk < 0)) {
      setErr('Free travel distance must be 0 km or more.');
      return;
    }
    if (mobile && (!isFinite(rate) || rate < 0)) {
      setErr('Per-km travel rate must be RM0.00 or more.');
      return;
    }
    const r = await saveTravelProfile(p.id, {
      mobileEnabled: mobile,
      radiusKm: radius,
      coverageAreas: cov,
      surchargePolicy: mobile ? { freeKm: fk, perKmRate: Math.round(rate * 100) / 100 } : null,
    });
    if (r.err) {
      setErr(r.err);
      return;
    }
    updateProfile(p.id, { radiusKm: radius });
    app.bump();
    app.showToast('Service coverage saved');
  };

  return (
    <>
      <Text style={{ fontFamily: SERIF, fontSize: 18, color: C.ink, fontWeight: '600', marginBottom: 10 }}>
        Service coverage <Text style={{ fontSize: 12, color: C.ink3 }}>· where you are and how far you go</Text>
      </Text>
      <Card style={{ marginBottom: 12 }}>
        <FieldL>Base location</FieldL>
        <Text style={{ fontSize: 11.5, color: C.ink3, marginBottom: 8 }} numberOfLines={1}>Now: {p.addr}</Text>
        <TextInput style={inp} value={street} onChangeText={setStreet} placeholder="Street / unit, e.g. Jalan Ampang" placeholderTextColor={C.ink3} />
        <TextInput
          style={[inp, { marginTop: 8, marginBottom: 8 }]}
          value={postcode}
          onChangeText={(v) => setPostcode(v.replace(/\D/g, '').slice(0, 5))}
          keyboardType="number-pad"
          maxLength={5}
          placeholder="Postcode, e.g. 56000"
          placeholderTextColor={C.ink3}
        />
        <CoverDrop
          label={`State · ${stateSel}`}
          open={openBaseState}
          onToggle={() => { setOpenBaseState(!openBaseState); setOpenBaseCity(false); }}
        >
          {MALAYSIAN_STATES.map((s) => (
            <Pressable key={s.name} onPress={() => { setStateSel(s.name); setCity(''); setOpenBaseState(false); }} style={dropRow}>
              <Text style={{ flex: 1, fontSize: 13.5, color: stateSel === s.name ? C.brand700 : C.ink, fontWeight: stateSel === s.name ? '700' : '400' }}>{s.name}</Text>
              {stateSel === s.name ? <Ionicons name="checkmark" size={14} color={C.brand700} /> : null}
            </Pressable>
          ))}
        </CoverDrop>
        <CoverDrop
          label={`City · ${city || 'pick a city'}`}
          open={openBaseCity}
          onToggle={() => { setOpenBaseCity(!openBaseCity); setOpenBaseState(false); }}
        >
          {(MALAYSIAN_STATES.find((s) => s.name === stateSel)?.cities || []).map((cty) => (
            <Pressable key={cty} onPress={() => { setCity(city === cty ? '' : cty); setOpenBaseCity(false); }} style={dropRow}>
              <Text style={{ flex: 1, fontSize: 13.5, color: city === cty ? C.brand700 : C.ink }}>{cty}</Text>
              {city === cty ? <Ionicons name="checkmark" size={14} color={C.brand700} /> : null}
            </Pressable>
          ))}
        </CoverDrop>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <Btn label={busy ? 'Locating…' : 'Use live location'} variant="o" size="sm" icon="navigate-outline" onPress={() => void runLive()} />
          <Btn label="Save base location" variant="b" size="sm" onPress={saveBase} />
        </View>

        <View style={{ borderTopWidth: 1, borderTopColor: C.line, marginTop: 14, paddingTop: 12 }}>
          <FieldL>States & cities you service</FieldL>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
            {cov.map((k) => (
              <Pressable key={k} onPress={() => setCov(cov.filter((x) => x !== k))} style={chip(true)}>
                <Text style={chipText(true)}>{k}  ✕</Text>
              </Pressable>
            ))}
          </View>
          <Text style={{ fontSize: 11, color: C.ink3, marginBottom: 10 }}>
            {cov.filter((k) => !k.includes(', ')).length}/3 states · {cov.filter((k) => k.includes(', ')).length}/9 cities — tap a selection above to remove it.
          </Text>
          <CoverDrop label={`Browse state · ${covState}`} open={openState} onToggle={() => { setOpenState(!openState); setOpenAdd(false); }}>
            {MALAYSIAN_STATES.map((s) => (
              <Pressable key={s.name} onPress={() => { setCovState(s.name); setOpenState(false); }} style={dropRow}>
                <Text style={{ flex: 1, fontSize: 13.5, color: covState === s.name ? C.brand700 : C.ink, fontWeight: covState === s.name ? '700' : '400' }}>{s.name}</Text>
                {covState === s.name ? <Ionicons name="checkmark" size={14} color={C.brand700} /> : null}
              </Pressable>
            ))}
          </CoverDrop>
          <CoverDrop label={`Add areas in ${covState}`} open={openAdd} onToggle={() => { setOpenAdd(!openAdd); setOpenState(false); }}>
            <Pressable onPress={() => toggleState(covState)} style={dropRow}>
              <Text style={{ flex: 1, fontSize: 13.5, color: cov.includes(covState) ? C.brand700 : C.ink, fontWeight: cov.includes(covState) ? '700' : '400' }}>Entire {covState}</Text>
              {cov.includes(covState) ? <Ionicons name="checkmark" size={14} color={C.brand700} /> : null}
            </Pressable>
            {(MALAYSIAN_STATES.find((s) => s.name === covState)?.cities || []).map((cty) => {
              const on = cov.includes(`${cty}, ${covState}`) || cov.includes(covState);
              return (
                <Pressable key={cty} onPress={() => toggleCity(cty, covState)} style={dropRow}>
                  <Text style={{ flex: 1, fontSize: 13.5, color: on ? C.brand700 : C.ink }}>{cty}</Text>
                  {on ? <Ionicons name="checkmark" size={14} color={C.brand700} /> : null}
                </Pressable>
              );
            })}
          </CoverDrop>

          <View style={{ borderTopWidth: 1, borderTopColor: C.line, marginTop: 14, paddingTop: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Pressable
                onPress={() => setMobile((m) => !m)}
                accessibilityLabel="Toggle mobile services"
                style={{ width: 42, height: 25, borderRadius: 999, backgroundColor: mobile ? C.green : C.line2, justifyContent: 'center', paddingHorizontal: 3 }}
              >
                <View style={{ width: 19, height: 19, borderRadius: 9.5, backgroundColor: C.white, transform: [{ translateX: mobile ? 17 : 0 }], boxShadow: '0 1px 2px rgba(0,0,0,0.22)' }} />
              </Pressable>
              <Text style={{ flex: 1, fontSize: 13, color: C.ink, fontWeight: '700' }}>I travel to customers</Text>
            </View>
            <Text style={lbl}>Service radius {mobile ? '' : '(coverage centre)'}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {[5, 10, 15, 20, 30, 50, 100].map((r) => (
                <Pressable key={r} onPress={() => setRadius(r)} style={chip(radius === r)}>
                  <Text style={chipText(radius === r)}>{r} km</Text>
                </Pressable>
              ))}
            </View>
            {mobile ? (
              <View style={{ borderTopWidth: 1, borderTopColor: C.line, marginTop: 12, paddingTop: 10 }}>
                <Text style={lbl}>Travel cost — charged to the customer</Text>
                <Text style={{ fontSize: 11.5, color: C.ink3, marginBottom: 8 }}>
                  The first km are free, then RM per km beyond that. Added to the booking price at checkout.
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11.5, color: C.ink2, marginBottom: 4 }}>Free distance (km)</Text>
                    <TextInput style={inp} value={freeKm} onChangeText={setFreeKm} keyboardType="decimal-pad" placeholder="5" placeholderTextColor={C.ink3} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11.5, color: C.ink2, marginBottom: 4 }}>Rate per km (RM)</Text>
                    <TextInput style={inp} value={perKmRate} onChangeText={setPerKmRate} keyboardType="decimal-pad" placeholder="1.50" placeholderTextColor={C.ink3} />
                  </View>
                </View>
              </View>
            ) : null}
            <Btn label="Save coverage" variant="p" size="sm" block style={{ marginTop: 12 }} onPress={saveCoverage} />
          </View>
        </View>
      </Card>
      {err ? (
        <View style={{ backgroundColor: C.redBg, borderRadius: R.md, padding: 11, marginTop: -6, marginBottom: 12 }}>
          <Text style={{ color: C.red, fontSize: 12.5 }}>{err}</Text>
        </View>
      ) : null}
    </>
  );
}

/** Application status -> existing Pill styling keys. */
const APP_PILL: Record<string, { pill: string; label: string }> = {
  draft: { pill: 'cancelled', label: 'Draft' },
  submitted: { pill: 'pending', label: 'Submitted' },
  under_review: { pill: 'pending', label: 'Under review' },
  approved: { pill: 'confirmed', label: 'Approved' },
  changes_requested: { pill: 'pending', label: 'Changes requested' },
  rejected: { pill: 'rejected', label: 'Not approved' },
};
/** Credential check status -> existing Pill styling keys. */
const CRED_PILL: Record<string, { pill: string; label: string }> = {
  pending: { pill: 'pending', label: 'Awaiting check' },
  approved: { pill: 'confirmed', label: 'Approved' },
  rejected: { pill: 'rejected', label: 'Rejected' },
};
