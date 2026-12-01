# Lab 10 Security Scan Results

Environment: macOS, Node v26.12.1, npm 11.20.0, run from the `campushub-backend` root on 2026-11-30. Findings and fixes are explained in [`docs/security-audit.md`](security-audit.md).

## 1. Dependency scan: `npm audit`

### Before remediation

```text
$ npm audit
# npm audit report

body-parser  2.0.0 - 2.3.0
Severity: high
body-parser vulnerable to Denial of Service via trailing bytes after a compressed request body - https://github.com/advisories/GHSA-27r3-jxmh-p828
fix available via `npm audit fix`
node_modules/body-parser

mongoose  9.0.0 - 9.11.3
Severity: high
Mongoose: Connection-level sanitizeFilter not applied - https://github.com/advisories/GHSA-gg4r-jv3p-qx3c
Mongoose: Discriminator key values matching inherited properties (e.g. __t: 'constructor') bypass schema casting and can poison collections - https://github.com/advisories/GHSA-wr5m-5jph-8m96
Mongoose walks into inherited properties when hydrating, setting, and merging, allowing overwrites of built-in functions (denial of service) and shared schema state - https://github.com/advisories/GHSA-8332-j7wj-wjw4
Mongoose: Prototype pollution via Schema.prototype.virtual() - https://github.com/advisories/GHSA-6972-9mcm-vhwj
fix available via `npm audit fix --force`
Will install mongoose@9.13.1, which is outside the stated dependency range
node_modules/mongoose

[... 26 moderate findings in dev tooling omitted: minimatch / glob via jest, eslint,
 @eslint/config-array, typescript-eslint and its @typescript-eslint/* packages ...]

28 vulnerabilities (26 moderate, 2 high)
```

High and critical findings:

| Package       | Version | Severity | Advisory                                               | Direct?                  | Fixed in |
| ------------- | ------- | -------- | ------------------------------------------------------ | ------------------------ | -------- |
| `mongoose`    | 9.10.2  | high     | GHSA-gg4r-jv3p-qx3c, GHSA-8332-j7wj-wjw4 (+2 moderate) | yes (runtime)            | 9.11.4   |
| `body-parser` | 2.3.0   | high     | GHSA-27r3-jxmh-p828                                    | no (via `express` 5.2.1) | 2.4.0    |

The client (`client/`) reported `found 0 vulnerabilities`.

### After remediation

With the author's approval, `mongoose` was upgraded to 9.13.1, `npm audit fix` refreshed the transitive `body-parser` to 2.4.0 (lockfile only, no `--force`), and `eslint` and `typescript-eslint` were bumped to 10.16.0 and 8.74.0.

```text
$ npm install --save-exact mongoose@9.13.1 eslint@10.16.0 typescript-eslint@8.74.0
$ npm audit fix

$ npm audit --audit-level=high; echo "exit: $?"
exit: 0          # no high or critical advisories

$ npm audit --omit=dev
found 0 vulnerabilities

$ npm audit
# npm audit report
glob  9.0.0 - 14.0.5        Severity: moderate   (via jest / test-exclude)
minimatch  7.0.0 - 11.0.0   Severity: moderate   GHSA-g3hv-75wg-m249
[... dependent @jest/* packages omitted ...]
fix available via `npm audit fix --force`
Will install jest@30.4.2, which is a breaking change
18 moderate severity vulnerabilities
```

| Severity | Before (all deps) | After (all deps) | After (`--omit=dev`, shipped code) |
| -------- | ----------------- | ---------------- | ---------------------------------- |
| critical | 0                 | 0                | 0                                  |
| high     | 2                 | **0**            | 0                                  |
| moderate | 26                | 18               | 0                                  |

The 18 remaining moderates all come from the `minimatch`/`glob` chain inside Jest's test tooling, which is never shipped. npm's only fix is `npm audit fix --force`, which would move `jest` to a different release line, so it is left as a documented residual risk (see `docs/security-audit.md` §4). CI runs `npm audit --audit-level=high` in the `security` job and fails on any new high or critical advisory.

## 2. Static analysis: `eslint-plugin-security`

`eslint-plugin-security@4.2.1` was installed as an approved dev dependency. All of its recommended rules run as `error` on `src/**/*.ts` (`eslint.config.mts`).

### Before remediation (first run after enabling the plugin)

```text
src/controllers/reservation.controller.ts:123:60 security/detect-object-injection - Generic Object Injection Sink
src/routes/__tests__/reservation.fuzz.test.ts:127:16 security/detect-object-injection - Generic Object Injection Sink
src/routes/__tests__/reservation.fuzz.test.ts:137:9 security/detect-object-injection - Generic Object Injection Sink
src/routes/__tests__/reservation.routes.test.ts:242:16 security/detect-object-injection - Generic Object Injection Sink
src/scripts/autoHeal.ts:63:26 security/detect-non-literal-fs-filename - Found readFile from package "node:fs/promises" with non literal argument at index 0
src/scripts/autoHeal.ts:154:13 security/detect-non-literal-fs-filename - Found writeFile from package "node:fs/promises" with non literal argument at index 0
src/scripts/autoHeal.ts:193:22 security/detect-non-literal-fs-filename - Found readFile from package "node:fs/promises" with non literal argument at index 0
src/services/reservation.service.ts:97:31 security/detect-object-injection - Generic Object Injection Sink
src/tests/contract.helper.ts:24:17 security/detect-object-injection - Variable Assigned to Object Injection Sink
src/tests/contract.helper.ts:36:26 security/detect-object-injection - Function Call Object Injection Sink
src/tests/contract.helper.ts:53:28 security/detect-object-injection - Function Call Object Injection Sink
src/tests/contract.helper.ts:59:63 security/detect-non-literal-regexp - Found non-literal argument to RegExp Constructor
src/tests/contract.helper.ts:73:28 security/detect-object-injection - Function Call Object Injection Sink
src/tests/contract.helper.ts:73:35 security/detect-object-injection - Function Call Object Injection Sink
src/tests/contract.helper.ts:78:23 security/detect-object-injection - Function Call Object Injection Sink
src/tests/lab2.test.ts:260:16 security/detect-object-injection - Generic Object Injection Sink
src/validation/reservation.validation.ts:34:5 security/detect-unsafe-regex - Unsafe Regular Expression
```

17 findings: 12 `detect-object-injection`, 3 `detect-non-literal-fs-filename`, 1 `detect-non-literal-regexp`, 1 `detect-unsafe-regex`. The plugin has no severity levels. The triage, with the real finding behind `autoHeal.ts:63` (SA-09), is in the audit (SA-09, SA-11, SA-12).

### After remediation

```text
$ npm run lint
> eslint . --max-warnings=0
(no output; exit code 0)
```

**0 findings** across the 60 linted files (`npx eslint . -f json`). The 17 original findings were resolved as follows:

| Finding(s)                                                                   | Resolution                                                                                                                                                                          |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 12 × `detect-object-injection` (controller, service, tests, contract helper) | Code rewritten without dynamic bracket access: typed lookups became functions, `Object.fromEntries(...filter)`, or `Map`s. The rule stays enabled everywhere.                       |
| `detect-unsafe-regex`, `reservation.validation.ts`                           | Timestamp shape regex rewritten without nested quantifiers, plus numeric range checks.                                                                                              |
| 3 × `detect-non-literal-fs-filename`, `autoHeal.ts`                          | Real issue at line 63 fixed (`AUTO_FIX_LOG_PATH` restricted to a plain `*.log` name, SA-09). The rule is then turned off for this one file under an approved, documented exception. |
| `detect-non-literal-regexp`, `contract.helper.ts`                            | The pattern comes from the repository's own OpenAPI file. The rule is turned off for this one file under an approved, documented exception.                                         |

The full `npm run check` (typecheck, lint, Prettier) passes.

## Verification after remediation

All commands below were re-run on 2026-11-30 after the dependency upgrades (`mongoose` 9.13.1, `body-parser` 2.4.0, `eslint` 10.16.0, `typescript-eslint` 8.74.0), with the local MongoDB.

| Command                                                                                         | Result                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run check` (tsc, eslint with security rules, Prettier)                                     | pass                                                                                                                                                         |
| `npm run build`                                                                                 | pass                                                                                                                                                         |
| `npm test` (Jest, 14 suites, in-memory MongoDB)                                                 | **449 / 449 passed**                                                                                                                                         |
| `npm run test:coverage`                                                                         | 449 / 449 passed; statements 99.58 %, branches 99.18 %, functions 100 %, lines 100 % (threshold 80 %)                                                        |
| `npm run test:contract` (Lab 2 / Lab 4 node:test suites against `docs/openapi.json`)            | **34 / 34 passed**                                                                                                                                           |
| `npx @redocly/cli@2.55.0 lint docs/openapi.json --extends spec`                                 | valid                                                                                                                                                        |
| `client/`: `npm test`, `npm run lint`, `npm run build`                                          | 36 / 36 passed; oxlint clean; build succeeded                                                                                                                |
| Playwright e2e (`npx playwright test`, throwaway `JWT_SECRET`, `MONGODB_DB_NAME=campushub_e2e`) | **4 / 4 passed** (chromium + webkit) after the upgrade; earlier, before the upgrade, 2 / 2 on two consecutive chromium runs, showing the suite can be re-run |

New security suites: `src/routes/__tests__/security.routes.test.ts` (forged, expired, and `alg: none` tokens; IDOR; NoSQL operator and prototype keys; parameter pollution), `src/routes/__tests__/auth.routes.test.ts`, `src/services/__tests__/token.service.test.ts`, `src/services/__tests__/auth.service.test.ts`, `src/middleware/__tests__/`, and `src/config/__tests__/auth.test.ts`.

### HTTP smoke checks

Each server was started with a throwaway `JWT_SECRET` and a separate `campushub_smoke` database (dropped afterwards), seeded with `npm run seed` first.

Starting without `JWT_SECRET` fails closed:

```text
$ node -r ts-node/register src/server.ts      # JWT_SECRET unset
Unable to start CampusHub: Invalid or missing JWT_SECRET: expected at least 32 characters.
```

`npm run dev` (ts-node):

```text
GET /health                                                HTTP/1.1 200 OK {"status":"ok","timestamp":"2026-12-01T05:01:20.338Z"}
x-powered-by header present?                               0
login student-a/student-b/admin token lengths              199/199/191
login wrong password                                       401 {"code":"INVALID_CREDENTIALS","message":"The user ID or password is incorrect."}
login {"userId":{"$ne":null}}                              400 {"code":"VALIDATION_ERROR","message":"JSON field names must not start with $, contain ., or name an object prototype."}
GET /reservations/user/student-a (no token)                401
GET /reservations/user/student-a (alg none token)          401
POST body with $where key                                  400 {"code":"VALIDATION_ERROR","message":"JSON field names must not start with $, contain ., or name an object prototype."}
POST as student-b (own booking)                            201 id=6b0e54a0e2aaada87e2fc8e5
GET student-b list as student-a                            403 {"code":"FORBIDDEN","message":"You are not allowed to access this resource."}
GET ?status[$ne]=X as student-b                            400
GET ?status=A&status=B as student-b                        400
PATCH cancel student-b booking as student-a                404 {"code":"RESERVATION_NOT_FOUND","message":"The reservation was not found."}
PATCH confirm seeded PENDING as student                    403 {"code":"FORBIDDEN","message":"You are not allowed to access this resource."}
PATCH confirm seeded PENDING as admin                      200
PATCH cancel own booking as student-b                      200
GET /resources (public, no token)                          200
POST as student-a with userId student-b (sent from file) -> {"code":"FORBIDDEN","message":"userId must match the authenticated user."} 403
```

`npm run start` (compiled `dist/`):

```text
GET /health                                                HTTP/1.1 200 OK {"status":"ok","timestamp":"2026-12-01T05:01:24.331Z"}
x-powered-by header present?                               0
login student-a/student-b/admin token lengths              199/199/191
login wrong password                                       401 {"code":"INVALID_CREDENTIALS","message":"The user ID or password is incorrect."}
login {"userId":{"$ne":null}}                              400 {"code":"VALIDATION_ERROR","message":"JSON field names must not start with $, contain ., or name an object prototype."}
GET /reservations/user/student-a (no token)                401
GET /reservations/user/student-a (alg none token)          401
POST body with $where key                                  400 {"code":"VALIDATION_ERROR","message":"JSON field names must not start with $, contain ., or name an object prototype."}
POST as student-b (own booking)                            201 id=6b0e54a4f74b348986b79626
GET student-b list as student-a                            403 {"code":"FORBIDDEN","message":"You are not allowed to access this resource."}
GET ?status[$ne]=X as student-b                            400
GET ?status=A&status=B as student-b                        400
PATCH cancel student-b booking as student-a                404 {"code":"RESERVATION_NOT_FOUND","message":"The reservation was not found."}
PATCH confirm seeded PENDING as student                    403 {"code":"FORBIDDEN","message":"You are not allowed to access this resource."}
PATCH confirm seeded PENDING as admin                      200
PATCH cancel own booking as student-b                      200
GET /resources (public, no token)                          200
POST as student-a with userId student-b (sent from file) -> {"code":"FORBIDDEN","message":"userId must match the authenticated user."} 403
```

The spoofed-`userId` request (last line of each block) is sent from a file so the shell cannot mangle the JSON quoting.
