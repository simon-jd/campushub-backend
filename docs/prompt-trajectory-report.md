# Prompt Trajectory Report

CampusHub, CS 5500 Lab 12. Evidence is the git history of `AGENTS.md` and `.cursorrules`, `docs/lab4-steering-log.md`, `docs/lab6-verification.md`, and the Lab 9 to Lab 10 diff of `e2e/`. This report does not reconstruct prompts that were never written down.

## 1. Context Rules Evolution

Lab 1 did not start with `.cursorrules`. The standing context was `AGENTS.md` (`1c8601b`, 85 lines, written in Chinese). It was explicitly a draft that had to be read before any Express server was generated. Its job was to stop the agent, not to describe a finished system.

The final context is the English `AGENTS.md` on `lab10-security-audit` (about 170 lines) plus a short `.cursorrules` that points at it. `.cursorrules` appeared in Lab 5 as a frontend-only list (functional components, no API calls from JSX, Tailwind, one typed API module, no CORS package on the backend). Lab 6 replaced that list with a pointer: do not duplicate standing rules, search `src/` and `client/src/` before reading, and keep historical verification logs out of automatic context via `.cursorignore`. The pointer is unchanged since `ff99165`. Policy growth after that landed in `AGENTS.md`, not in a second copy of the same rules.

Rules that were added because an unconstrained agent would loop or land in the wrong layer:

| Addition | Why it had to be a standing rule |
| --- | --- |
| Human review is recorded only when a person actually reviewed. Agent self-checks are not approval. | A green command was being treated as sign-off. |
| Direct dependencies are an allowlist. New packages need a reason and approval before the lockfile changes. | The agent reaches for a library (JWT, CORS, a test runner) instead of the constraint the lab already set. |
| Do not weaken `tsconfig`, ESLint scope, or a rule to make a failure disappear. No `any`, `@ts-ignore`, or `eslint-disable` as a private fix. | Compiler suggestions and lint noise invite a "fix" that deletes the check. Lab 4 hit this on the `FilterQuery` diagnostic. |
| Call direction is Routes → Controllers → Services → Models, and Mongoose queries live only in Services. | Lab 1 forbade database work in Services because there was no database yet. Left unchanged, that sentence would have pushed queries into Controllers or started a repair loop against the linter. Lab 3 rewrote the boundary and said why. |
| Follow `docs/openapi.json`. Success bodies are the domain object. Errors are `{ code, message }`. | Agents wrap payloads in `data` or `error` unless the contract is named. |
| Overlap is half-open, cancellation releases the interval immediately, and a status is never a legal source for itself. | Conflict logic is easy to "simplify" into closed intervals or a silent no-op update. |
| Lightweight questions stay in source. Shared domain types live in `src/types/reservation.ts` and are re-exported by the client. | Lab 6 measured that loading the whole tree, lockfiles, and old lab logs made the agent restate history instead of the current chain. |
| Every `/reservations*` route requires a bearer token. Passwords are scrypt hashes. `JWT_SECRET` has no default and is read only in `src/config/`. | Lab 10's audit found the API trusted `userId` from the body. A later agent will omit auth again unless the rule names the routes. |
| The two `eslint-plugin-security` exceptions are one file and one rule each, and they are written down in `docs/security-audit.md`. | A blanket security-lint disable would hide the next finding. |

The early file and the final file disagree on purpose. The Lab 1 draft exists to delay generation. The final file exists so generation can proceed inside boundaries that already failed once.

## 2. Steering Efficiency Analysis

### Reservation conflict logic (Lab 4)

The recorded log is `docs/lab4-steering-log.md`. The agent had `AGENTS.md`, `docs/openapi.json`, the Mongoose models, and the Lab 2/3 code. Three failures are written there as events from that lab, not as illustrations.

**Initial prompts were specific enough to start the feature and not specific enough to pin versions or validator context.** The agent produced a real Mongoose type name, a seed pattern already used for resources, and a test comment that sounded like the scenario. Each was plausible. None was checked against the installed package or the fixture that was actually built.

**Failure loops**

1. **`FilterQuery` hallucination.** `listResources` and `listUserReservations` were typed with `import type { FilterQuery } from 'mongoose'`. Typecheck failed: mongoose 9.10.2 (the pin at the time) has no such export; the type is `QueryFilter`. The compiler suggested a default import, which is a dead end, and the next obvious repairs were `any` or an `eslint-disable`. That is a loop: each change makes the diagnostic move while the code gets worse.
2. **Copied seed upsert.** `seedResources` uses `findOneAndUpdate` with `runValidators: true`. Copying it onto reservations fails at runtime because the `endTime` validator reads `this.startTime`, and on an update `this` is the query, not the document. The error accuses the timestamps. Chasing the fixture data would not have fixed it.
3. **Comment that contradicted the assertion.** A Lab 4 test comment said both of a student's bookings were present. The assertion expected one id, and `object()` was called on an array even though that helper rejects arrays. A wrong comment survives a green build and steers the next edit.

**Correction without hand-written syntax.** The remediation prompts in the log name the evidence and forbid the escape hatches. For the type, the agent had to grep `Model.find` in `node_modules/mongoose/types/models.d.ts` and the declaration in `query.d.ts`, then use that name. For the seed, it had to state what `this` is bound to under `findOneAndUpdate` versus `document.save()`, and prove it with a throwaway script before choosing `save()`. For the test, the assertion stayed, and the comment had to be re-derived from the fixtures. The log records typecheck clean, lint clean with no new suppressions, and the suite at 32/32. `reservation.service.ts` still imports `QueryFilter`. That is the same rule as incident 1, still in the file.

### Playwright reservation journeys (Lab 9, corrected in Lab 10)

There is no separate Lab 9 steering log. What follows is the commits, not a reconstructed chat.

**Initial result.** `4de01f7` added `e2e/reservation.spec.ts`, `e2e/scenarios/reservation.feature`, `e2e/global-setup.ts`, and `playwright.config.ts`. The feature file states two journeys: book Study Room 302, and show a conflict when a second student takes the same window on 3D Printer A. The spec matched the Lab 5 UI: a Student ID field, no password. Global setup only seeded the catalog. For the application that existed on `main` at that commit, the prompt was effective. The suite described the product behavior the later labs kept: create a reservation, surface a double-booking, and show the caller's bookings.

**The failure was stale context, not a bad selector.** Lab 10 replaced the student-id control with `POST /api/v1/auth/login` and a bearer token. A spec that still filled "Student ID" would not be a flaky test. It would be a test of a page that no longer exists. Leaving it would also teach the next agent that reservations are anonymous. The Lab 10 diff (`749be60`) is the correction:

- Global setup refuses to start when `DEMO_USER_PASSWORD` is unset, so a missing secret fails once, before the browser, instead of as a seed error plus a failed login.
- The spec signs in as seeded students `student-a` and `student-b`, signs out between them, and asserts the HTTP status (`201`, then `409`) as well as the alert text.
- Cleanup cancels through the API with the caller's token, so reruns do not accumulate bookings and a failed UI step can still release the slot.
- Assertions look at the time window under test, because earlier runs may have left other rows for that user.

That is the same steering pattern as Lab 4: point at the contract that is actually installed (here, the login route and the seed accounts), and do not edit the assertion down to whatever the old UI still happens to render. The syntax in the spec was produced in the Lab 10 change set. It was not pasted in by hand outside that change.

`npm test` still runs Jest only. Playwright stays on `npm run test:e2e` because it needs a database, `JWT_SECRET`, `DEMO_USER_PASSWORD`, and browsers. Folding it into `npm test` would make the GitHub Actions job, which has none of those, fail for a reason that is not a product bug.

## 3. Agentic SDLC Reflection

Across the semester, the decision that determined whether CampusHub was correct moved out of the editor and into the rules, the contract, and the checks around the agent.

Lab 1's `AGENTS.md` was a short draft whose job was to stop generation until a person had read it. Services were forbidden from touching the database, because persistence did not exist yet. That constraint was right for one week and wrong afterward. When MongoDB arrived, the useful work was not typing the queries. It was rewriting the boundary: Mongoose calls live only in Services, Controllers stay on HTTP, and a rule change has to say why. The standing file, not a single prompt, is what kept later labs from collapsing the layers.

Lab 4 showed what steering looks like when the output is plausible and wrong. The agent imported `FilterQuery`, which older Mongoose code uses, while this pin exports `QueryFilter`. It copied a resource seed onto a reservation schema whose validator cannot see sibling fields during an update. It wrote a comment about two bookings above an assertion that expected one. The fixes did not come from hand-editing syntax. The prompts named the installed type file, forbade `any` and `eslint-disable`, and required a throwaway probe before a copied pattern could be trusted. Playwright followed the same pattern. The Lab 9 suite typed a student id because that was the UI. After login replaced that control, the spec was pointed at the auth contract and at a missing password that fails before the browser opens.

Review at the end is of evidence. Coverage thresholds, the OpenAPI contract, the security audit, and the requirement that a lint exception name its reason are what get checked before a diff is trusted. The agent still writes the functions. What remains is deciding which constraints may change, and refusing to treat a green command as a substitute for the rule that produced it.
