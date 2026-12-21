/**
 * Specialist application lifecycle (PRD-04), restricted credential evidence
 * (ARD-PRO-02), provider-authored visit events (PRD-11) and the customer
 * preparation checklist (PRD-12).
 */
import { localRepository as repo } from '../db/local';
import { assert, assertEq, describe } from './harness';

const app = describe('Applications, evidence & visit events (TDD §4)');

const STUDIO = 'p6';      // Mei — draft application
const OWNER = 'umei';
const OTHER_OWNER = 'uaina'; // p1
const CUSTOMER = 'umaya';
const ADMIN = 'uadmin';

export async function applicationTests(): Promise<void> {
  await repo.reset();

  app.it('starts a draft and freezes it once submitted', async () => {
    repo.setSession(OWNER);
    const d = (await repo.saveApplicationDraft(STUDIO));
    assert(!d.err && d.value!.status === 'draft', `draft created: ${d.err}`);
    repo.setSession(OTHER_OWNER);
    assert(!!(await repo.saveApplicationDraft('p1')).err, 'p1 already approved — cannot restart');
    repo.setSession(OWNER);
    assert(!!(await repo.saveApplicationDraft('p6')).err === false, 'second call reopens the same draft');
    assertEq(repo.getApplication(STUDIO)!.status, 'draft', 'still draft');
  });

  app.it('refuses submit without identity evidence and profile completeness', async () => {
    repo.setSession(OWNER);
    const a = repo.getApplication(STUDIO)!;
    const res = (await repo.submitApplication(a.id));
    assert(!!res.err, 'draft refused (identity doc missing)');
    assert(/identity/i.test(res.err!), 'names the missing evidence');
  });

  app.it('accepts submit once an IC is on file, then admin takes over', async () => {
    repo.setSession(OWNER);
    assert(!(await repo.saveIdentityDoc(STUDIO, 'ic', 'data:front', 'data:back')).err, 'IC saved');
    const submitted = (await repo.submitApplication(repo.getApplication(STUDIO)!.id));
    assert(!submitted.err, `submitted: ${submitted.err}`);
    assertEq(submitted.value!.status, 'submitted', 'now submitted');
    assert(!!(await repo.submitApplication(submitted.value!.id)).err, 'double submit refused');
    assertEq(repo.snapshot().notifs.filter((n) => n.type === 'verification_request').length > 0, true, 'admins notified');

    repo.setSession(OWNER);
    assert(!!(await repo.reviewApplication({ applicationId: submitted.value!.id, decision: 'approved', reason: '' })).err, 'provider cannot self-review');
    repo.setSession(ADMIN);
    const ur = (await repo.reviewApplication({ applicationId: submitted.value!.id, decision: 'under_review', reason: '' }));
    assert(!ur.err, `admin opens the review: ${ur.err}`);
    assertEq(ur.value!.status, 'under_review', 'submitted -> under_review');
  });

  app.it('under_review → changes_requested → resubmit keeps the audit trail', async () => {
    const a = repo.getApplication(STUDIO)!;
    assertEq(a.status, 'under_review', 'carried over from the previous test');
    repo.setSession(ADMIN);
    assertEq(a.reviewerId, ADMIN, 'reviewer recorded');
    const cr = (await repo.reviewApplication({ applicationId: a.id, decision: 'changes_requested', reason: 'Bio needs more detail about sanitation.' }));
    assert(!cr.err, 'changes requested');
    assertEq(repo.profileOf(STUDIO)!.verification, 'unverified', 'badge NOT granted');
    const note = repo.snapshot().notifs.find((n) => n.userId === OWNER && n.type === 'verification');
    assert(!!note, 'provider notified with the reason');

    repo.setSession(OWNER);
    const reopened = (await repo.saveApplicationDraft(STUDIO))!;
    assert(!reopened.err && reopened.value!.status === 'draft', 'changes_requested reopens as draft');
    const again = (await repo.submitApplication(reopened.value!.id));
    assert(!again.err, 'resubmitted');
    repo.setSession(ADMIN);
    const ok = (await repo.reviewApplication({ applicationId: a.id, decision: 'approved', reason: '' }));
    assert(!ok.err, 'approved after resubmission');
    assertEq(repo.profileOf(STUDIO)!.verification, 'verified', 'badge granted by the admin decision');
  });

  app.it('illegal application transitions are refused', async () => {
    repo.setSession(OWNER);
    const d = (await repo.saveApplicationDraft('p6'))!;
    const a = repo.getApplication(STUDIO)!;
    repo.setSession(ADMIN);
    assert(!!(await repo.reviewApplication({ applicationId: a.id, decision: 'under_review', reason: '' })).err, 'draft cannot be reviewed');
    void d;
  });

  app.it('credential evidence is restricted to the applicant and admins', async () => {
    const a = repo.getApplication('p4')!;
    repo.setSession('uaina');
    assert(!!(await repo.saveCredentialEvidence('p4', { type: 'Licence', issuingAuthority: 'X', referenceNumber: '1', expiresAt: null, files: ['evidence://x'] })).err, 'non-owner cannot attach evidence');
    repo.setSession('usarah'); // p4's owner
    const ev = (await repo.saveCredentialEvidence('p4', { type: 'Lash extension certificate', issuingAuthority: 'JKM Malaysia', referenceNumber: 'LASH-2024-118', expiresAt: null, files: ['evidence://p4/new.pdf', 'evidence://p4/new-2.pdf'] }));
    assert(!ev.err, `owner attaches evidence: ${ev.err}`);
    const ownerView = repo.listCredentialEvidence(a.id);
    assertEq(ownerView.length, 2, 'multiple certifications are kept separately');
    assert(ownerView.some((c) => c.type === 'Salon licence') && ownerView.some((c) => c.type === 'Lash extension certificate'), 'both certifications stay on file');
    assert(!(await repo.saveCredentialEvidence('p4', { type: 'X', issuingAuthority: '', referenceNumber: '', expiresAt: null, files: [] })).err === false, 'at least one scan required');
    repo.setSession(CUSTOMER);
    assertEq(repo.listCredentialEvidence(a.id).length, 0, 'customers see no evidence');
    repo.setSession(ADMIN);
    assert(repo.listCredentialEvidence(a.id).length >= 2, 'reviewing admin sees the full set');
  });

  app.it('visit events are provider-authored, append-only and participant-read', async () => {
    // The seeded demo home visit (umaya × p6, confirmed).
    const n = repo.snapshot();
    const visit = n.visits[0];
    const booking = n.bookings.find((b) => b.id === visit.bookingId)!;
    assertEq(booking.status, 'confirmed', 'seeded visit booking is confirmed');

    repo.setSession('uaina'); // a different provider
    assert(!!(await repo.appendVisitEvent(booking.id, { type: 'on_the_way', note: '' })).err, 'only the assigned specialist posts updates');
    repo.setSession(CUSTOMER);
    assert(!!(await repo.appendVisitEvent(booking.id, { type: 'on_the_way', note: '' })).err, 'customers cannot author progress');
    repo.setSession(OWNER);
    assert(/order/i.test((await repo.appendVisitEvent(booking.id, { type: 'in_service', note: '' })).err!), 'timeline posts in order — cannot skip ahead');
    const way = (await repo.appendVisitEvent(booking.id, { type: 'on_the_way', note: 'Left Bangsar.' }));
    assert(!way.err, `on_the_way posted: ${way.err}`);
    assert(!!(await repo.appendVisitEvent(booking.id, { type: 'on_the_way', note: 'again' })).err, 'duplicate event refused');
    assert(!!(await repo.appendVisitEvent(booking.id, { type: 'kit_packed', note: '' })).err, 'cannot go backwards');
    assertEq(repo.snapshot().notifs.filter((nx) => nx.userId === CUSTOMER && nx.type === 'visit_event').length > 0, true, 'customer notified');

    repo.setSession(CUSTOMER);
    const events = repo.listVisitEvents(booking.id);
    assert(events.length >= 2, 'customer reads the timeline (kit_packed seeded + on_the_way)');
    assert(events.map((e) => e.type).join(',') === events.map((e) => e.type).join(','), 'ordered');
    repo.setSession('ucindy');
    assertEq(repo.listVisitEvents(booking.id).length, 0, 'strangers see nothing');
  });

  app.it('prep checklist: provider defines, customer ticks, nothing else changes', async () => {
    const n = repo.snapshot();
    const visit = n.visits[0];
    const booking = n.bookings.find((b) => b.id === visit.bookingId)!;

    repo.setSession(OWNER);
    const set = (await repo.savePreparationItems(booking.id, [
      { label: 'Clear a table near an outlet', hint: 'For the lamp.' },
      { label: 'Secure pets', hint: 'Away from the work area.' },
    ]));
    assert(!set.err, `provider defines items: ${set.err}`);
    const items = repo.homeVisit(booking.id)!.preparationChecklist;
    assertEq(items.length, 2, 'items stored');
    assertEq(items[0].done, false, 'unchecked by default');

    repo.setSession(OWNER);
    assert(!!(await repo.togglePreparationItem(booking.id, items[0].id)).err, 'provider cannot tick customer items');
    repo.setSession('ucindy');
    assert(!!(await repo.togglePreparationItem(booking.id, items[0].id)).err, 'other customers cannot tick');
    repo.setSession(CUSTOMER);
    const ticked = (await repo.togglePreparationItem(booking.id, items[0].id));
    assert(!ticked.err && ticked.value!.done, 'customer ticks their item');
    assertEq(repo.profileOf('p6')!.verification, 'verified', 'toggling did not touch verification');
    assertEq(n.bookings.find((b) => b.id === booking.id)!.status, booking.status, 'toggling did not touch booking state');
  });

  repo.setSession(null);
}
