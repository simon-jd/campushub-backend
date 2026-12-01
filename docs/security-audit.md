# Lab 10 Security Audit and Threat Model

- **Date:** 2026-11-30
- **Scope:** `campushub-backend` Express API (`src/`), its CI auto-heal tool, and the React client's use of the API.
- **Method:** dependency scan with `npm audit`; static analysis with `eslint-plugin-security` 4.2.1 (all recommended rules as errors); manual OWASP Top 10 (2021) review of routes, controllers, services, models, and middleware, carried out by the AI coding agent (Claude Code) under the author's direction.
- **Raw scan output:** [`docs/security-scan-results.md`](security-scan-results.md).
- **Human review status:** The author approved the remediation, the dependency upgrades, and the two lint exceptions in chat on 2026-11-30. No line-by-line review by the author is recorded yet (see §6).

## 1. System and trust boundaries

```text
Browser (React client, Vite proxy)
   │  HTTPS in production / HTTP on localhost
   ▼
Express app ── /api/v1/health          public
           ── /api/v1/resources        public catalog
           ── /api/v1/auth/login       public, issues JWT       (new in Lab 10)
           ── /api/v1/reservations*    bearer JWT required       (new in Lab 10)
   │
   ▼
Services ── Mongoose ── MongoDB (resources, reservations, users)

CI (GitHub Actions) ── auto-heal script ── external LLM API (receives Jest log + source)
```

| Asset                                         | Threat actor                           | Entry point                                 |
| --------------------------------------------- | -------------------------------------- | ------------------------------------------- |
| Reservations (who booked what, when)          | Any network client, another student    | `/reservations*` path, query, and JSON body |
| Ability to confirm or cancel bookings         | Student acting outside their role      | `PATCH /reservations/:id/{cancel,confirm}`  |
| Demo user credentials and the JWT signing key | Online guessing, leaked config         | `/auth/login`, `.env`, logs                 |
| Repository files                              | Untrusted LLM output, CI env misconfig | `src/scripts/autoHeal.ts`                   |
| Service availability                          | Oversized or hostile payloads, ReDoS   | JSON parser, validators                     |

## 2. Prioritized findings

Severity uses the impact if exploited against this app. Status is the state after this lab's changes.

| ID    | Severity | OWASP 2021                      | Finding                                                                                                                                                                                                                                                                                       | Status                      |
| ----- | -------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| SA-01 | Critical | A01 Broken Access Control       | **No authentication; IDOR on every reservation route.** Anyone could `PATCH /reservations/{id}/cancel` any booking. ObjectIds are predictable (timestamp + counter), so ids can be enumerated. Anyone could also `GET /reservations/user/{anyUser}`.                                          | Fixed                       |
| SA-02 | High     | A01 / A07 Identification        | **Identity spoofing on create.** `POST /reservations` trusted the `userId` in the body, so a client could book under someone else's name.                                                                                                                                                     | Fixed                       |
| SA-03 | High     | A01 (missing RBAC)              | **Confirm was open to everyone.** `PATCH /reservations/{id}/confirm` is a staff action but needed no role.                                                                                                                                                                                    | Fixed                       |
| SA-04 | High     | A06 Vulnerable Components       | **`mongoose` 9.10.2** has 2 high and 2 moderate advisories (GHSA-gg4r-jv3p-qx3c, GHSA-8332-j7wj-wjw4, GHSA-wr5m-5jph-8m96, GHSA-6972-9mcm-vhwj). Upgraded to 9.13.1.                                                                                                                          | Fixed                       |
| SA-05 | High     | A06 Vulnerable Components       | **`body-parser` 2.3.0** (transitive, via `express` 5.2.1) has a DoS from trailing bytes after a compressed body (GHSA-27r3-jxmh-p828). Mitigated here: every JSON parser uses `inflate: false`, so compressed bodies get `415` before decompression. Refreshed to 2.4.0 with `npm audit fix`. | Fixed                       |
| SA-06 | Medium   | A03 Injection (NoSQL)           | **Operator injection into Mongoose filters.** The audit found no exploitable path: Controllers accept only identifier strings, ISO timestamps, or enum literals; schemas use `cast: false` and `strict: 'throw'`. There was no central guard, though.                                         | Hardened (defense in depth) |
| SA-07 | Medium   | A03 / A04 (parameter pollution) | **HTTP parameter pollution.** `?status=A&status=B` arrives as an array. Each Controller rejected it on its own, but no shared rule covered new routes.                                                                                                                                        | Hardened                    |
| SA-08 | Low      | A09 / A05 (error handling)      | **Unhandled exceptions.** Verified that Express 5 forwards rejected async handlers to `errorHandler`, which returns a generic `500 INTERNAL_ERROR` without stacks. A missing `JWT_SECRET` now fails closed.                                                                                   | Verified, no change needed  |
| SA-09 | Low      | A01 / A05                       | **Auto-heal log path was unvalidated.** `AUTO_FIX_LOG_PATH` could name any file, and its tail is sent to an external LLM API, so a misconfigured CI variable could leak secrets. The tool's write path was already limited to existing editable `src/` files.                                 | Fixed                       |
| SA-10 | Low      | A05 Security Misconfiguration   | **`X-Powered-By: Express`** header disclosed the framework.                                                                                                                                                                                                                                   | Fixed                       |
| SA-11 | Low      | A04 / DoS (ReDoS)               | `security/detect-unsafe-regex` flagged the ISO timestamp validator (optional group over a bounded quantifier). It was not exploitable (anchored, input ≤ 16 KiB), but it was refactored.                                                                                                      | Fixed                       |
| SA-12 | Info     | —                               | `security/detect-object-injection` flagged typed lookups such as `TRANSITION_CONFLICTS[target]`. These were false positives, because keys are TypeScript unions. They were rewritten as functions or `Map`s, so the rule stays enabled everywhere.                                            | Fixed                       |

### Requested audits (Part 2)

1. **NoSQL injection: `src/services/reservation.service.ts`.** Every user-supplied filter value reaches the Service already validated as a `string` by `parseReservationInput`, `isIdentifier`, `isReservationStatus`, or `isObjectIdOrHexString`. A body such as `{"userId": {"$ne": null}}` fails `isIdentifier` and returns `400`. As defense in depth, user-controlled equality filters now use explicit `$eq` (`listUserReservations`, the ownership filter in `updateReservationStatus`, and `login`), and `rejectUnsafeInput` blocks `$`- and `.`-prefixed keys before Controllers run. Mongoose's global `sanitizeFilter` was **not** enabled: it would rewrite the Service's own `$ne`, `$lt`, and `$in` operators, and GHSA-gg4r-jv3p-qx3c reports that it is not applied at connection level in this version.
2. **Authorization / IDOR: `src/routes/reservation.routes.ts`.** Before this lab, no route had any authentication, so any client could cancel, confirm, or list any user's reservations (SA-01 to SA-03). See the remediation in §3.
3. **OWASP review of `src/controllers/reservation.controller.ts`.**
   - _Unhandled exceptions:_ none found. Async handlers return Promises that Express 5 forwards. Validation failures are handled explicitly.
   - _Parameter pollution:_ every handler rejects unknown query keys, and array values fail the string guards. The rule is now central in `rejectUnsafeInput` (SA-07).
   - _Broken access control:_ the Controller trusted `body.userId` and performed transitions without knowing the caller (SA-01 to SA-03).
   - _Mass assignment:_ not exploitable. `parseReservationInput` accepts exactly four fields, `status` is set by the Service, and the schema is `strict: 'throw'`.

## 3. Remediation

| Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Fixes        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| **`src/middleware/auth.ts`.** `requireAuth` verifies `Authorization: Bearer <JWT>` and stores `{userId, role}` on `response.locals.actor`. On failure it returns `401 UNAUTHORIZED` with `WWW-Authenticate`. `requireRole('ADMIN')` guards confirm. `requireSelfOrAdmin` enforces `:userId === token.sub` on the listing route (`403 FORBIDDEN`).                                                                                                                                      | SA-01, SA-03 |
| **Ownership in the Service.** `updateReservationStatus(id, target, actor)` adds `userId: {$eq: actor.userId}` to the same `findOneAndUpdate` that performs the transition, unless the actor is an ADMIN. Middleware cannot see the stored owner without a database query, which the architecture rules forbid there. Doing the check inside the write also closes the check-then-act race. Another student's reservation returns `404 RESERVATION_NOT_FOUND`, so ids cannot be probed. | SA-01        |
| **Create.** `createReservationController` returns `403 FORBIDDEN` when `body.userId` differs from the token subject.                                                                                                                                                                                                                                                                                                                                                                   | SA-02        |
| **JWT implementation (`src/services/token.service.ts`).** HS256 on `node:crypto`, with no new runtime dependency. Only the exact header this server issues is accepted (so `alg: none` and algorithm-confusion tokens fail). Signatures are compared in constant time. `iss`, `sub`, `role`, `iat`, and `exp` are required. Tokens are at most 2 KiB. The TTL defaults to 1 h (60 s – 24 h allowed).                                                                                   | SA-01        |
| **Login (`POST /api/v1/auth/login`).** Passwords are stored as salted scrypt hashes (`src/services/auth.service.ts`). Unknown users and wrong passwords cost the same scrypt work and get the same `401 INVALID_CREDENTIALS`, which prevents account enumeration. The response sets `Cache-Control: no-store`. Demo users are seeded from `DEMO_USER_PASSWORD`, so no credential is committed.                                                                                         | SA-01, SA-02 |
| **`src/config/auth.ts`.** `JWT_SECRET` (≥ 32 chars, no default) is validated at server start and on each verification, so a missing secret fails closed.                                                                                                                                                                                                                                                                                                                               | SA-01, SA-08 |
| **`src/middleware/sanitize.ts`.** `rejectUnsafeInput` returns `400 VALIDATION_ERROR` for query or body keys that start with `$`, contain `.`, or are `__proto__`/`constructor`/`prototype`. It also rejects duplicated query parameters and JSON nested 8 or more levels deep. Requests are **rejected rather than stripped**: silently dropping keys changes the client's request, and Express 5 recomputes `req.query` on every access, so in-place stripping does not persist.      | SA-06, SA-07 |
| **Explicit `$eq`** on user-controlled equality filters in Services.                                                                                                                                                                                                                                                                                                                                                                                                                    | SA-06        |
| `app.disable('x-powered-by')`                                                                                                                                                                                                                                                                                                                                                                                                                                                          | SA-10        |
| `AUTO_FIX_LOG_PATH` restricted to `^[A-Za-z0-9_-]{1,100}\.log$` in `src/config/autoHeal.ts`.                                                                                                                                                                                                                                                                                                                                                                                           | SA-09        |
| Timestamp validator: shape regex without nested quantifiers, plus numeric range checks. Typed lookups were rewritten without dynamic bracket access.                                                                                                                                                                                                                                                                                                                                   | SA-11, SA-12 |
| `eslint-plugin-security` added. All recommended rules run as `error`, so `npm run lint` fails on any new finding.                                                                                                                                                                                                                                                                                                                                                                      | Process      |
| **CI.** A new `security` job runs `npm audit --audit-level=high` and uploads the log.                                                                                                                                                                                                                                                                                                                                                                                                  | SA-04, SA-05 |
| **Contract.** `docs/openapi.json` 1.3.0 documents the `bearerAuth` scheme, `/auth/login`, and the `401`/`403` responses, and the HTTP suites assert against it. The React client gained a sign-in form, and the Playwright journeys sign in as seeded users.                                                                                                                                                                                                                           | —            |

### Reviewed lint exceptions (approved by the author)

`eslint-plugin-security` flags every non-literal argument, so it cannot tell a validated value from an attacker-controlled one. Two exceptions were approved, each scoped to one file and one rule in `eslint.config.mts`:

| File                           | Rule disabled                             | Why it is safe                                                                                                                                                                                                                                      |
| ------------------------------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/scripts/autoHeal.ts`      | `security/detect-non-literal-fs-filename` | Reads come from `readdir('src')` and the validated `*.log` name (SA-09). Writes happen only after `applyPatch` matches the agent's path against the list of existing editable `src/` files (`isEditableSourcePath`: no `..`, no tests, no scripts). |
| `src/tests/contract.helper.ts` | `security/detect-non-literal-regexp`      | The pattern comes from the repository's own `docs/openapi.json`, never from request input, and only test code uses it.                                                                                                                              |

## 4. Residual risks and follow-ups

| Risk                                                                  | Why it remains                                                                                                                                                            |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SA-04 / SA-05 dependency advisories                                   | Resolved: `mongoose` 9.13.1 and `body-parser` 2.4.0, approved by the author. `npm audit --audit-level=high` now exits 0.                                                  |
| No rate limiting or lockout on `/auth/login` (A07)                    | `AGENTS.md` allows no in-process state beyond the booking queue, and no rate-limit dependency is approved. Should be enforced at a reverse proxy, or added with approval. |
| Bearer tokens cannot be revoked before `exp`                          | Stateless JWT by design. The TTL is capped at 24 h (default 1 h).                                                                                                         |
| Demo accounts share one password from `.env`                          | Lab scope has no registration or password-change flow.                                                                                                                    |
| The API listens on HTTP at 127.0.0.1                                  | TLS is expected at the deployment's proxy. Tokens must never be sent over plain HTTP off localhost.                                                                       |
| No CSP or other browser security headers (no `helmet`)                | Not on the dependency allowlist. The client keeps the token in memory only, never in `localStorage`, to limit XSS impact.                                                 |
| 18 moderate advisories in dev tooling (`minimatch`/`glob` via `jest`) | Dev-only, never shipped (`npm audit --omit=dev` finds 0). npm's only fix is `--force`, which would move `jest` to a different release line.                               |
| Booking lock is per process                                           | Pre-existing, documented in `reservation.service.ts`. Unrelated to this lab.                                                                                              |

## 5. Verification

Results of `npm run check`, `npm run build`, `npm test`, `npm run test:contract`, the client suites, Playwright, and the HTTP smoke checks are recorded in [`docs/security-scan-results.md`](security-scan-results.md#verification-after-remediation).

## 6. Author review (to be completed by the author)

> `AGENTS.md` §1: agent self-checks are not human approval. Fill this in after reading the diff yourself.

- Reviewer: repository author
- Date: 2026-11-30 (approvals given in chat)
- Files read: _to be filled in by the author_
- Prompts given to the AI agent (Claude Code): the full Lab 10 brief, with the instruction to complete it and leave author-only items blank. That brief includes the Part 2 prompt: "Analyze src/controllers/reservation.controller.ts for OWASP Top 10 security vulnerabilities, specifically checking for unhandled exceptions, parameter pollution, and broken access controls. Produce a prioritized vulnerability report." The author made these design decisions when asked: add `eslint-plugin-security`; add a demo login endpoint with seeded passwords instead of a token script; make confirm ADMIN-only; allow the two scoped lint exceptions; upgrade `mongoose`, `body-parser`, `eslint`, and `typescript-eslint`.
- Findings you disagree with, or extra issues you found: _to be filled in by the author_
- Decision on SA-04 / SA-05 (dependency upgrades): approved and applied on 2026-11-30.
- Approval: approved by the author in chat on 2026-11-30. This records the author's own instruction, not an agent self-check (`AGENTS.md` §1).
