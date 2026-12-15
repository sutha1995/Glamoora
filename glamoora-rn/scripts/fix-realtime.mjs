// Add the hot tables to the supabase_realtime publication so the app's
// postgres_changes channel receives updates. Run: node scripts/fix-realtime.mjs <password>
import pg from 'pg';

const PW = process.argv[2];
const client = new pg.Client({
  connectionString: `postgresql://postgres.pyxnxfahmeajwvpcsahb:${encodeURIComponent(PW)}@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres`,
});
await client.connect();

const TABLES = [
  'bookings', 'notifs', 'reviews', 'profiles', 'services', 'portfolio',
  'payouts', 'payout_accounts', 'applications', 'credentials',
  'customer_addresses', 'travel_profiles', 'home_visits', 'visit_events',
  'reports', 'favourites', 'blocked_slots', 'breaks', 'availability',
  'id_docs', 'categories',
];

const existing = (await client.query(
  `select tablename from pg_publication_tables where pubname = 'supabase_realtime'`
)).rows.map((r) => r.tablename);

for (const t of TABLES) {
  if (existing.includes(t)) {
    console.log(`already in publication: ${t}`);
    continue;
  }
  try {
    await client.query(`alter publication supabase_realtime add table public."${t}"`);
    console.log(`added to publication: ${t}`);
  } catch (e) {
    console.log(`FAILED ${t}: ${e.message}`);
  }
}
await client.end();
