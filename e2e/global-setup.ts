import { execFileSync } from 'node:child_process';

// Seed the catalog and demo accounts before the specs run. Upserts leave existing bookings in
// place, so the specs scope their assertions to per-run time windows and cancel what they book.
export default function globalSetup(): void {
  // The specs sign in with the same password the seed hashes; check it up front so a missing
  // value fails with one clear message instead of a seed error plus failed logins.
  if (!process.env.DEMO_USER_PASSWORD) {
    throw new Error(
      'DEMO_USER_PASSWORD is not set. Export the demo account password (12-128 characters) ' +
        'before running Playwright; `npm run seed` and the specs both read it.',
    );
  }
  execFileSync('npm', ['run', 'seed'], {
    cwd: process.cwd(),
    stdio: 'inherit',
    env: process.env,
  });
}
