/**
 * Moderation queue (PRD Phase 15) — reports, content removal, suspensions.
 * Every action goes through the repository so the same rules (and audit
 * trail) apply whichever backend is wired in.
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Image, Pressable, Text, TextInput, View } from 'react-native';
import { repo } from '../db';
import type { ReportAction } from '../db/repository';
import type { Report } from '../types';
import { useApp } from '../store';
import { C, R, SERIF } from '../theme';
import { publicProviderLocation } from '../provideraddress';
import { fmtDate, timeAgo } from '../utils';
import { Avatar, Btn, Card, Chip, Empty, Note, Pill, Row, SectionTitle, Stars } from './ui';
import { DocTile, IdDocEvidence } from './iddoc';

const TARGET_ICON: Record<Report['targetType'], keyof typeof Ionicons.glyphMap> = {
  provider: 'person',
  portfolio: 'images',
  review: 'star',
};

export function ReportsPanel() {
  const app = useApp();
  const d = app.db;
  const v = app.version;
  const [acting, setActing] = useState<string | null>(null);

  const groups = useMemo(() => {
    const open = d.reports.filter((r) => r.status === 'open');
    const closed = d.reports.filter((r) => r.status !== 'open');
    return { open, closed };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.reports, v]);

  const describe = (r: Report) => {
    const provider = d.profiles.find((p) => p.id === r.providerId);
    if (r.targetType === 'provider') {
      return { title: provider?.displayName || 'Unknown studio', sub: publicProviderLocation(provider?.addr || ''), extra: provider ? `★ ${provider.avg.toFixed(1)} (${provider.reviewCount})` : '' };
    }
    if (r.targetType === 'portfolio') {
      const item = d.portfolio.find((x) => x.id === r.targetId);
      return { title: item?.caption || 'Portfolio item', sub: provider?.displayName || '', extra: item ? 'Artwork ' + item.art : 'Content already removed' };
    }
    const review = d.reviews.find((x) => x.id === r.targetId);
    const customer = review ? d.users.find((u) => u.id === review.customerId) : undefined;
    return {
      title: review ? `Review by ${customer?.name || 'a customer'}` : 'Review',
      sub: provider?.displayName || '',
      extra: review ? `★ ${review.rating} · “${review.comment.slice(0, 60)}${review.comment.length > 60 ? '…' : ''}”` : 'Content already removed',
    };
  };

  const act = async (r: Report, action: ReportAction, status: Report['status'], resolution: string) => {
    const res = await repo.resolveReport(r.id, resolution, action, status);
    if (res.err) {
      app.showToast(res.err);
      return;
    }
    setActing(null);
    app.bump();
    app.showToast(status === 'dismissed' ? 'Report dismissed' : action === 'suspend_provider' ? 'Studio suspended' : action === 'remove_content' ? 'Content removed' : 'Report resolved');
  };

  return (
    <View>
      <SectionTitle title="Open reports" />
      {groups.open.length ? (
        groups.open.map((r) => {
          const info = describe(r);
          const reporter = d.users.find((u) => u.id === r.reporterId);
          const isOpen = acting === r.id;
          return (
            <Card key={r.id} style={{ marginBottom: 10 }}>
              <Row style={{ gap: 10, alignItems: 'flex-start' }}>
                <View style={{ width: 36, height: 36, borderRadius: R.md, backgroundColor: C.redBg, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={TARGET_ICON[r.targetType]} size={17} color={C.red} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 13.5, color: C.ink, fontWeight: '700' }} numberOfLines={1}>{r.reason}</Text>
                  <Text style={{ fontSize: 11.5, color: C.ink3 }} numberOfLines={1}>
                    {r.targetType} · {info.title} {info.sub ? '· ' + info.sub : ''}
                  </Text>
                  {r.detail ? <Text style={{ fontSize: 12.5, color: C.ink2, marginTop: 5 }}>{r.detail}</Text> : null}
                  {info.extra ? <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 3 }} numberOfLines={2}>{info.extra}</Text> : null}
                  <Text style={{ fontSize: 10.5, color: C.ink3, marginTop: 5 }}>
                    Reported by {reporter?.name || 'a user'} · {timeAgo(r.createdAt)}
                  </Text>
                </View>
              </Row>

              {isOpen ? (
                <View style={{ marginTop: 10, backgroundColor: C.brand50, borderWidth: 1, borderColor: C.brand100, borderRadius: R.md, padding: 11 }}>
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: C.ink2, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8 }}>
                    Take action
                  </Text>
                  {r.targetType !== 'provider' ? (
                    <Btn
                      label="Remove this content"
                      variant="d"
                      size="sm"
                      block
                      icon="trash-outline"
                      onPress={() => act(r, 'remove_content', 'resolved', 'Content removed after moderation review.')}
                      style={{ marginBottom: 7 }}
                    />
                  ) : null}
                  <Btn
                    label={r.targetType === 'provider' ? 'Suspend studio' : 'Suspend the studio'}
                    variant="d"
                    size="sm"
                    block
                    icon="remove-circle-outline"
                    onPress={() => act(r, 'suspend_provider', 'resolved', 'Studio suspended pending further review.')}
                    style={{ marginBottom: 7 }}
                  />
                  <Btn
                    label="No action needed"
                    variant="o"
                    size="sm"
                    block
                    onPress={() => act(r, 'none', 'resolved', 'Reviewed — no action needed.')}
                    style={{ marginBottom: 7 }}
                  />
                  <Btn label="Dismiss report" variant="o" size="sm" block onPress={() => act(r, 'none', 'dismissed', 'Dismissed as not a violation.')} />
                </View>
              ) : (
                <View style={{ flexDirection: 'row', gap: 7, marginTop: 10 }}>
                  <Btn label="Review" variant="p" size="xs" onPress={() => setActing(r.id)} />
                  <Btn label="Dismiss" variant="o" size="xs" onPress={() => act(r, 'none', 'dismissed', 'Dismissed as not a violation.')} />
                </View>
              )}
            </Card>
          );
        })
      ) : (
        <Empty icon="shield-checkmark-outline" title="Queue is clear" text="No open reports. Content reports filed by customers land here." />
      )}

      {groups.closed.length ? (
        <View>
          <SectionTitle title="Handled" />
          <Card flush>
            {groups.closed.slice(0, 12).map((r) => {
              const info = describe(r);
              return (
                <View key={r.id} style={{ padding: 11, paddingHorizontal: 13, borderBottomWidth: 1, borderBottomColor: C.line }}>
                  <Row style={{ gap: 8 }}>
                    <Text style={{ flex: 1, fontSize: 12.5, color: C.ink, fontWeight: '700' }} numberOfLines={1}>{r.reason}</Text>
                    <Pill status={r.status === 'resolved' ? 'confirmed' : 'cancelled'} label={r.status === 'resolved' ? 'Resolved' : 'Dismissed'} />
                  </Row>
                  <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 2 }} numberOfLines={2}>
                    {info.title} · {r.resolution}
                    {r.resolvedAt ? ' · ' + fmtDate(new Date(r.resolvedAt).toISOString().slice(0, 10)) : ''}
                  </Text>
                </View>
              );
            })}
          </Card>
        </View>
      ) : null}

      <Note>
        Removing content also recomputes the studio rating. Suspension hides the studio from booking and
        shows an honest warning on the profile — the verified badge is never granted automatically.
      </Note>
    </View>
  );
}

/** Compact verification queue shown at the top of the providers tab. */
export function VerificationQueue() {
  const app = useApp();
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<{ uri: string; title: string } | null>(null);
  const pending = app.db.profiles.filter((p) => p.verification === 'pending');
  if (!pending.length) return null;

  const review = async (
    applicationId: string,
    decision: 'under_review' | 'approved' | 'changes_requested' | 'rejected',
    name: string
  ) => {
    const res = await repo.reviewApplication({ applicationId, decision, reason });
    if (res.err) {
      app.showToast(res.err);
      return;
    }
    setReason('');
    app.bump();
    app.showToast(
      decision === 'approved'
        ? name + ' approved — verified badge granted ✓'
        : decision === 'under_review'
        ? 'Application moved to under review'
        : decision === 'changes_requested'
        ? 'Changes requested'
        : 'Application rejected'
    );
  };

  return (
    <>
    <Card style={{ marginBottom: 12, borderColor: C.goldBg, backgroundColor: C.goldBg }}>
      <Row style={{ gap: 8, marginBottom: 4 }}>
        <Ionicons name="shield-checkmark" size={16} color={C.gold} />
        <Text style={{ fontFamily: SERIF, fontSize: 16.5, color: C.ink, fontWeight: '600' }}>
          {pending.length} awaiting verification
        </Text>
      </Row>
      {pending.map((p) => {
        const doc = repo.identityDoc(p.id);
        const appData = repo.getApplication(p.id);
        const creds = appData ? repo.listCredentialEvidence(appData.id) : [];
        const canDecide = !!appData && (appData.status === 'submitted' || appData.status === 'under_review');
        return (
          <View key={p.id} style={{ paddingVertical: 8, borderTopWidth: 1, borderTopColor: 'rgba(185,138,62,0.2)' }}>
            <Row style={{ gap: 10 }}>
              <Avatar name={p.displayName} size={34} uri={p.photo || undefined} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 13, color: C.ink, fontWeight: '700' }} numberOfLines={1}>{p.displayName}</Text>
                <Row style={{ gap: 5 }}>
                  <Stars n={Math.round(p.avg)} size={10} />
                  <Text style={{ fontSize: 11, color: C.ink3 }}>
                    {p.avg.toFixed(1)} · {app.db.services.filter((s) => s.providerId === p.id && s.active).length} services
                  </Text>
                </Row>
              </View>
              {appData ? (
                <Pill status={APP_STATUS_PILL[appData.status].pill} label={APP_STATUS_PILL[appData.status].label} />
              ) : null}
            </Row>

            <View style={{ marginTop: 8, backgroundColor: C.white, borderRadius: R.sm, padding: 9 }}>
              <Row style={{ gap: 5, marginBottom: 7 }}>
                <Ionicons name="document-text" size={11} color={C.ink3} />
                <Text style={{ fontSize: 10, fontWeight: '700', color: C.ink3, textTransform: 'uppercase', letterSpacing: 0.6 }}>
                  {doc
                    ? doc.type === 'ic' ? 'Identity · MyKad front + back' : 'Identity · Passport (1 page)'
                    : 'Identity · not on file'}
                </Text>
              </Row>
              {doc ? (
                <IdDocEvidence doc={doc} />
              ) : (
                <Text style={{ fontSize: 11.5, color: C.ink3 }}>No identity document was submitted.</Text>
              )}
            </View>

            <View style={{ marginTop: 8, backgroundColor: C.white, borderRadius: R.sm, padding: 9 }}>
              <Row style={{ gap: 5, marginBottom: creds.length ? 3 : 7 }}>
                <Ionicons name="ribbon-outline" size={11} color={C.ink3} />
                <Text style={{ fontSize: 10, fontWeight: '700', color: C.ink3, textTransform: 'uppercase', letterSpacing: 0.6 }}>
                  Certifications · {creds.length} attached
                </Text>
              </Row>
              {creds.length ? (
                creds.map((c, i) => (
                  <View
                    key={c.id}
                    style={{
                      paddingVertical: 7,
                      borderTopWidth: i > 0 ? 1 : 0, borderTopColor: C.line,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 12.5, color: C.ink, fontWeight: '700' }} numberOfLines={1}>{c.type}</Text>
                        <Text style={{ fontSize: 11, color: C.ink3 }} numberOfLines={1}>
                          {[c.issuingAuthority, c.referenceNumber, c.expiresAt ? 'exp ' + c.expiresAt : null].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                      <Pill status={CRED_STATUS_PILL[c.reviewStatus].pill} label={CRED_STATUS_PILL[c.reviewStatus].label} />
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                      {c.files.map((uri, j) => (
                        <Pressable
                          key={j}
                          onPress={() => setPreview({ uri, title: (c.type || 'Document') + (c.files.length > 1 ? ' · scan ' + (j + 1) : '') })}
                          accessibilityLabel={'Preview ' + (c.type || 'document') + (c.files.length > 1 ? ', scan ' + (j + 1) : '')}
                        >
                          <DocTile label={(c.type || 'Document') + (c.files.length > 1 ? ' · ' + (j + 1) : '')} uri={uri} size={48} />
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ))
              ) : (
                <Text style={{ fontSize: 11.5, color: C.ink3 }}>No certifications attached yet.</Text>
              )}
            </View>

            {canDecide && appData ? (
              <View style={{ marginTop: 8 }}>
                <TextInput
                  value={reason}
                  onChangeText={setReason}
                  placeholder="Review note — required for changes requested / rejection"
                  placeholderTextColor={C.ink3}
                  style={{
                    borderWidth: 1, borderColor: C.line2, borderRadius: R.sm, backgroundColor: C.white,
                    padding: 9, paddingHorizontal: 11, fontSize: 12.5, color: C.ink, marginBottom: 7,
                  }}
                />
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  {appData.status === 'submitted' ? (
                    <Btn label="Start review" variant="o" size="xs" onPress={() => review(appData.id, 'under_review', p.displayName)} />
                  ) : null}
                  <Btn label="Approve" variant="p" size="xs" onPress={() => review(appData.id, 'approved', p.displayName)} />
                  <Btn label="Request changes" variant="w" size="xs" onPress={() => review(appData.id, 'changes_requested', p.displayName)} />
                  <Btn label="Reject" variant="d" size="xs" onPress={() => review(appData.id, 'rejected', p.displayName)} />
                </View>
              </View>
            ) : !appData ? (
              <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ flex: 1, fontSize: 11.5, color: C.ink3 }}>No specialist application on file.</Text>
                <Chip mono onPress={() => { repo.setVerification(p.id, 'verified'); app.bump(); app.showToast(p.displayName + ' verified ✓'); }}>
                  Verify anyway
                </Chip>
              </View>
            ) : null}
          </View>
        );
      })}
      <Note>
        Approving an application grants the verified badge. Requesting changes or rejecting keeps the
        studio unverified until it resubmits — the badge is never granted automatically.
      </Note>
    </Card>
    {preview ? (
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 150, backgroundColor: 'rgba(20,16,13,0.8)', justifyContent: 'center', padding: 22 }}>
        <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setPreview(null)} />
        <View style={{ alignItems: 'center' }}>
          {preview.uri.startsWith('data:') || preview.uri.startsWith('http') ? (
            <Image source={{ uri: preview.uri }} resizeMode="contain" style={{ width: '100%', maxWidth: 340, height: 340, borderRadius: R.lg }} />
          ) : (
            <DocTile label={preview.title} uri={preview.uri} size={240} />
          )}
          <Text style={{ color: C.white, fontSize: 14, fontWeight: '700', marginTop: 12, textAlign: 'center' }}>{preview.title}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 11.5, marginTop: 3, textAlign: 'center' }}>
            Certification evidence · visible only to admins and the studio owner
          </Text>
          <Pressable onPress={() => setPreview(null)} style={{ backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, marginTop: 16 }}>
            <Text style={{ color: C.white, fontSize: 12.5, fontWeight: '600' }}>Close</Text>
          </Pressable>
        </View>
      </View>
    ) : null}
    </>
  );
}

/** Pending certification evidence for non-draft applications. */
export function CredentialQueue() {
  const app = useApp();
  const [preview, setPreview] = useState<{ uri: string; title: string } | null>(null);
  const pending = app.db.credentials.filter((c) => {
    if (c.reviewStatus !== 'pending') return false;
    const a = app.db.applications.find((x) => x.id === c.applicationId);
    return !!a && a.status !== 'draft';
  });
  if (!pending.length) return null;

  const decide = async (credentialId: string, decision: 'approved' | 'rejected') => {
    const res = await repo.reviewCredential(credentialId, decision);
    if (res.err) {
      app.showToast(res.err);
      return;
    }
    app.bump();
    app.showToast(decision === 'approved' ? 'Certification approved' : 'Certification rejected');
  };

  return (
    <>
    <Card style={{ marginBottom: 12, borderColor: C.brand100, backgroundColor: C.brand50 }}>
      <Row style={{ gap: 8, marginBottom: 4 }}>
        <Ionicons name="ribbon" size={16} color={C.brand700} />
        <Text style={{ fontFamily: SERIF, fontSize: 16.5, color: C.ink, fontWeight: '600' }}>
          {pending.length} certification{pending.length === 1 ? '' : 's'} awaiting check
        </Text>
      </Row>
      {pending.map((c) => {
        const a = app.db.applications.find((x) => x.id === c.applicationId);
        const p = a ? app.db.profiles.find((x) => x.id === a.providerId) : undefined;
        return (
          <View key={c.id} style={{ paddingVertical: 9, borderTopWidth: 1, borderTopColor: C.brand100 }}>
            <Row style={{ gap: 8 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 13, color: C.ink, fontWeight: '700' }}>{c.type}</Text>
                <Text style={{ fontSize: 11.5, color: C.ink3, marginTop: 2 }}>
                  {[p?.displayName, c.issuingAuthority, c.referenceNumber, c.expiresAt ? 'exp ' + c.expiresAt : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Pill status={CRED_STATUS_PILL[c.reviewStatus].pill} label={CRED_STATUS_PILL[c.reviewStatus].label} />
            </Row>
            {c.files.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 }}>
                {c.files.map((uri, i) => (
                  <Pressable
                    key={i}
                    onPress={() => setPreview({ uri, title: c.type + (c.files.length > 1 ? ' · scan ' + (i + 1) : '') })}
                    accessibilityLabel={'Preview ' + c.type + (c.files.length > 1 ? ', scan ' + (i + 1) : '')}
                  >
                    <DocTile label={(c.type || 'Document') + (c.files.length > 1 ? ' · ' + (i + 1) : '')} uri={uri} size={48} />
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
              <Btn label="Approve" variant="p" size="xs" onPress={() => void decide(c.id, 'approved')} />
              <Btn label="Reject" variant="d" size="xs" onPress={() => void decide(c.id, 'rejected')} />
            </View>
          </View>
        );
      })}
      <Note>
        Approving an application approves its pending certifications. Later certification edits return here for a check.
      </Note>
    </Card>
    {preview ? (
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 150, backgroundColor: 'rgba(20,16,13,0.8)', justifyContent: 'center', padding: 22 }}>
        <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setPreview(null)} />
        <View style={{ alignItems: 'center' }}>
          {preview.uri.startsWith('data:') || preview.uri.startsWith('http') ? (
            <Image source={{ uri: preview.uri }} resizeMode="contain" style={{ width: '100%', maxWidth: 340, height: 340, borderRadius: R.lg }} />
          ) : (
            <DocTile label={preview.title} uri={preview.uri} size={240} />
          )}
          <Text style={{ color: C.white, fontSize: 14, fontWeight: '700', marginTop: 12, textAlign: 'center' }}>{preview.title}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 11.5, marginTop: 3, textAlign: 'center' }}>
            Certification evidence · visible only to admins and the studio owner
          </Text>
          <Pressable onPress={() => setPreview(null)} style={{ backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10, marginTop: 16 }}>
            <Text style={{ color: C.white, fontSize: 12.5, fontWeight: '600' }}>Close</Text>
          </Pressable>
        </View>
      </View>
    ) : null}
    </>
  );
}

/** Application status -> existing Pill styling keys. */
const APP_STATUS_PILL: Record<string, { pill: string; label: string }> = {
  draft: { pill: 'cancelled', label: 'Draft' },
  submitted: { pill: 'pending', label: 'Submitted' },
  under_review: { pill: 'pending', label: 'Under review' },
  approved: { pill: 'confirmed', label: 'Approved' },
  changes_requested: { pill: 'pending', label: 'Changes requested' },
  rejected: { pill: 'rejected', label: 'Not approved' },
};
/** Credential check status -> existing Pill styling keys. */
const CRED_STATUS_PILL: Record<string, { pill: string; label: string }> = {
  pending: { pill: 'pending', label: 'Awaiting check' },
  approved: { pill: 'confirmed', label: 'Approved' },
  rejected: { pill: 'rejected', label: 'Rejected' },
};
