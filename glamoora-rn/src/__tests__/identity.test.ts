/**
 * Identity-document upload rules (PRD-03, PRD §7):
 * IC = front + back (two images), passport = one page only, restricted
 * access (owner + reviewing admins), and verification cannot be requested
 * without identity evidence.
 */
import { localRepository as repo } from '../db/local';
import { passwordProblem } from '../db/password';
import { assert, assertEq, describe } from './harness';

const idt = describe('Identity documents (PRD-03)');

/** p6 (Mei Chen) is unverified with a complete profile — good for the happy path. */
const STUDIO = 'p6';
const OWNER = 'umei';
const CUSTOMER = 'umaya';
const ADMIN = 'uadmin';
const IC_FRONT = 'data:image/jpeg;base64,demo-ic-front';
const IC_BACK = 'data:image/jpeg;base64,demo-ic-back';
const PP_PAGE = 'data:image/jpeg;base64,demo-passport-page';

export async function identityTests(): Promise<void> {
  await repo.reset();

  idt.it('only the studio owner can save identity evidence', async () => {
    repo.setSession(CUSTOMER);
    assert(!!(await repo.saveIdentityDoc(STUDIO, 'ic', IC_FRONT, IC_BACK)).err, 'a customer cannot submit for a studio');
    repo.setSession('uadmin');
    assert(!!(await repo.saveIdentityDoc(STUDIO, 'ic', IC_FRONT, IC_BACK)).err, 'not even an admin writes on behalf of the owner');
  });

  idt.it('an IC needs both sides; a passport is one page only', async () => {
    repo.setSession(OWNER);
    const noFront = (await repo.saveIdentityDoc(STUDIO, 'ic', '', IC_BACK));
    assert(!!noFront.err, 'ic without a front refused');
    const noBack = (await repo.saveIdentityDoc(STUDIO, 'ic', IC_FRONT, ''));
    assert(!!noBack.err, 'ic without a back refused');
    assert(/front and back/i.test(noBack.err!), 'explains both sides are required');
    const ppWithBack = (await repo.saveIdentityDoc(STUDIO, 'passport', PP_PAGE, IC_BACK));
    assert(!!ppWithBack.err, 'passport + back page refused');
    assert(/one page/i.test(ppWithBack.err!), 'explains the passport single-image rule');
    const bigDoc = (await repo.saveIdentityDoc(STUDIO, 'ic', 'x'.repeat(700_000), IC_BACK));
    assert(!!bigDoc.err, 'oversized image refused');
  });

  idt.it('saves the IC once both sides are present', async () => {
    repo.setSession(OWNER);
    const res = (await repo.saveIdentityDoc(STUDIO, 'ic', IC_FRONT, IC_BACK));
    assert(!res.err, `owner IC accepted: ${res.err}`);
    const doc = repo.identityDoc(STUDIO)!;
    assertEq(doc.type, 'ic', 'document type stored');
    assertEq(doc.front, IC_FRONT, 'front stored');
    assertEq(doc.back, IC_BACK, 'back stored (IC keeps both sides)');
    assert(doc.submittedAt > 0, 'timestamped');
    const names = repo.events().map((e) => e.name);
    assert(names.includes('id_doc_saved'), 'analytics event recorded');
  });

  idt.it('restricted read: only the owner and admins see the document', async () => {
    repo.setSession(OWNER);
    assert(!!repo.identityDoc(STUDIO), 'owner reads their own document');
    repo.setSession(ADMIN);
    assert(!!repo.identityDoc(STUDIO), 'a reviewing admin reads it');
    repo.setSession(CUSTOMER);
    assertEq(repo.identityDoc(STUDIO), undefined, 'customers get nothing');
    repo.setSession('ulina');
    assertEq(repo.identityDoc('p1'), undefined, 'no cross-provider leak either');
  });

  idt.it('verification cannot be requested without identity evidence', async () => {
    repo.setSession(OWNER);
    repo.removeIdentityDoc(STUDIO);
    assert(!repo.identityDoc(STUDIO), 'document gone');
    const res = (await repo.requestVerification(STUDIO));
    assert(!!res.err, 'thin application refused');
    assert(/identity/i.test(res.err!), 'says the identity document is missing');
  });

  idt.it('a single passport page completes the application', async () => {
    repo.setSession(OWNER);
    const pp = (await repo.saveIdentityDoc(STUDIO, 'passport', PP_PAGE));
    assert(!pp.err, `passport accepted: ${pp.err}`);
    const doc = repo.identityDoc(STUDIO)!;
    assertEq(doc.type, 'passport', 'passport type stored');
    assertEq(doc.back, null, 'passport must have no back page');
    const res = (await repo.requestVerification(STUDIO));
    assert(!res.err, `request accepted with the doc: ${res.err}`);
    assertEq(repo.profileOf(STUDIO)!.verification, 'pending', 'now in the queue');
  });

  idt.it('evidence is frozen once the studio is verified or suspended', async () => {
    repo.setSession(ADMIN);
    repo.setVerification(STUDIO, 'suspended');
    repo.setSession(OWNER);
    assert(!!(await repo.saveIdentityDoc(STUDIO, 'ic', IC_FRONT, IC_BACK)).err, 'suspended studios must contact support');
    repo.setSession(ADMIN);
    repo.setVerification(STUDIO, 'verified');
    repo.setSession(OWNER);
    assert(!!(await repo.saveIdentityDoc(STUDIO, 'ic', IC_FRONT, IC_BACK)).err, 'a verified studio cannot restage evidence');
    repo.setSession(OWNER);
    repo.removeIdentityDoc(STUDIO);
    assert(!!repo.identityDoc(STUDIO), 'removal refused too, pending or verified');
  });

  idt.it('refuses to touch unknown studios', async () => {
    assert(!!(await repo.saveIdentityDoc('missing', 'ic', IC_FRONT, IC_BACK)).err, 'unknown provider refused');
  });

  idt.it('google sign-in is hosted-only in the local backend', async () => {
    repo.setSession(CUSTOMER);
    const msg = await repo.signInWithGoogle();
    assert(!!msg, 'local backend refuses Google OAuth');
    assert(/hosted backend/i.test(msg!), 'explains where Google sign-in works');
  });

  idt.it('a customer can self-declare as a provider once', async () => {
    repo.setSession(CUSTOMER);
    const bad = await repo.becomeProvider({ biz: '', bio: '', phone: '', area: '', cats: [] });
    assert(!!bad, 'missing business name refused');
    const res = await repo.becomeProvider({
      biz: 'Maya Studio', bio: 'Lash artist', phone: '+60 12-000 0000', area: 'Bukit Bintang, KL', cats: ['c1'],
    });
    assert(!res, `provider onboarding accepted: ${res}`);
    assertEq(repo.me()?.role, 'provider', 'role upgraded');
    const p = repo.myProfile();
    assert(!!p, 'provider profile created');
    assertEq(p!.displayName, 'Maya Studio', 'business name stored');
    assertEq(p!.verification, 'unverified', 'never auto-verified');
    assertEq(repo.snapshot().profiles.filter((x) => x.userId === CUSTOMER).length, 1, 'exactly one provider profile');
    const again = await repo.becomeProvider({ biz: 'Maya Studio 2', bio: '', phone: '', area: '', cats: ['c1'] });
    assert(!!again, 'second upgrade refused');
  });

  idt.it('password reset is hosted-only in the local backend', async () => {
    repo.setSession(null);
    assertEq(passwordProblem('short'), 'Password must be at least 8 characters.', 'short passwords refused');
    assertEq(passwordProblem('abcdefgh'), 'Password must include letters and numbers.', 'letters-only passwords refused');
    assertEq(passwordProblem('glam1234'), null, 'letters + digits accepted');
    assertEq(await repo.requestPasswordReset('not-an-email'), 'Please enter a valid email.', 'invalid reset email refused');
    const sent = await repo.requestPasswordReset('maya@glamoora.my');
    assert(!!sent && /hosted backend/i.test(sent), 'local backend explains password reset is hosted-only');
    const prepared = await repo.preparePasswordReset();
    assert(!!prepared && /hosted backend/i.test(prepared), 'local recovery link is hosted-only');
    const updated = await repo.updatePassword('glam1234');
    assert(!!updated && /hosted backend/i.test(updated), 'local password update is hosted-only');
  });

  repo.setSession(null);
}
