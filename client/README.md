# CampusHub client

React UI for the CampusHub API. The contract is `../docs/openapi.json`.

```sh
npm ci
npm test
npm run dev
```

`npm run dev` serves `http://127.0.0.1:5173` and proxies `/api` to the backend at `http://127.0.0.1:3000`. Start the backend before booking.

## Signing in

The resource directory is public. Booking and **My Bookings** require signing in with a seeded demo account (`student-a`, `student-b`, `user-456`, or `admin`). The backend's `npm run seed` creates them with the password in its `DEMO_USER_PASSWORD` environment variable; the server also needs `JWT_SECRET` (see `../.env-example`).

- The sign-in form calls `POST /api/v1/auth/login` through `src/api/campushubApi.ts`. Bookings are always made for the signed-in user.
- The bearer token is kept only in memory in the API module, never in `localStorage` or cookies, so an injected script cannot read it from storage. Reloading the page signs you out.
- Reservation requests send `Authorization: Bearer <token>`; `GET /resources` does not.
- If a reservation request returns `401` (for example, an expired token), the session is dropped and the sign-in form explains why. **Sign out** clears the token.

## End-to-end tests

The Playwright suite at the repository root (`npm run test:e2e`) seeds the demo accounts and signs in as `student-a` and `student-b`. Export the variables in the shell first; Playwright, the seed, and the dev server read them from the environment, and the specs do not read `.env`:

```sh
JWT_SECRET=<at least 32 random characters> DEMO_USER_PASSWORD=<12-128 characters> \
  MONGODB_DB_NAME=campushub_e2e npx playwright test --project=chromium
```

A separate `MONGODB_DB_NAME` keeps development data untouched. Each test books on its own future day and cancels its bookings afterwards, so the suite can be re-run against the same database.
