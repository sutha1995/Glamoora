/**
 * Verification entry point: `npm run verify`.
 *
 * Runs every suite against the real seeded marketplace data through the
 * repository seam, so the PRD's acceptance criteria are checked end to end:
 * slot generation, double-booking prevention, ownership rules, review rules,
 * mock payments, moderation, analytics and the offline AI parser.
 */
import { runSuite, summary } from './harness';
import { slotTests } from './slots.test';
import { searchTests } from './search.test';
import { bookingTests } from './booking.test';
import { moderationTests } from './moderation.test';
import { metricsTests } from './metrics.test';
import { assistantTests } from './assistant.test';
import { recommendTests } from './recommend.test';
import { identityTests } from './identity.test';
import { travelTests, mapshareTests } from './travel.test';
import { paymentsTests } from './payments.test';
import { applicationTests } from './applications.test';
import { emailTests } from './emails.test';
import { trackingTests } from './tracking.test';
import { accountTests } from './account.test';
import { providerAddressTests } from './provideraddress.test';

async function main(): Promise<void> {
  console.log('Glamoora — marketplace rules & offline AI verification');
  console.log('(runs on plain Node against the seeded local repository)');

  await runSuite(slotTests);
  await runSuite(searchTests);
  await runSuite(bookingTests);
  await runSuite(moderationTests);
  await runSuite(metricsTests);
  await runSuite(assistantTests);
  await runSuite(recommendTests);
  await runSuite(identityTests);
  await runSuite(travelTests);
  await runSuite(mapshareTests);
  await runSuite(paymentsTests);
  await runSuite(applicationTests);
  await runSuite(emailTests);
  await runSuite(trackingTests);
  await runSuite(accountTests);
  await runSuite(providerAddressTests);

  process.exit(await summary());
}

main().catch((e) => {
  console.error('\nVerification crashed:', e);
  process.exit(1);
});
