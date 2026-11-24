import { execFileSync } from 'node:child_process';

// Seed the catalog before Playwright boots the API. Upserts leave existing bookings in place.
export default function globalSetup(): void {
  execFileSync('npm', ['run', 'seed'], {
    cwd: process.cwd(),
    stdio: 'inherit',
    env: process.env,
  });
}
