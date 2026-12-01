import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
  type Response,
  type TestInfo,
  test,
} from '@playwright/test';

const SUCCESS_MESSAGE = 'Reservation confirmed.';
const CONFLICT_MESSAGE = 'This resource is already reserved for the selected time window.';

// Study Rooms is the accessible name of the ROOM filter. Equipment filters EQUIPMENT.
const ROOM_FILTER = 'Study Rooms';
const EQUIPMENT_FILTER = 'Equipment';

// Seeded by `npm run seed` (see e2e/global-setup.ts); both are STUDENT accounts.
const FIRST_STUDENT = 'student-a';
const SECOND_STUDENT = 'student-b';

// Cleanup talks to the API directly so it still runs when a UI step has failed.
const API_URL = 'http://127.0.0.1:3000/api/v1';

interface CreatedReservation {
  id: string;
  userId: string;
}

// Reservations this test created, cancelled in afterEach so seeded accounts do not
// accumulate bookings across runs.
let created: CreatedReservation[] = [];

test.describe('Campus Resource Reservation Engine', () => {
  test.beforeEach(() => {
    created = [];
  });

  test.afterEach(async ({ request }) => {
    await cancelCreated(request, created);
  });

  test('student successfully reserves an available study room', async ({ page }, testInfo) => {
    const day = openDay(testInfo, 0);
    const start = atTime(day, 10, 0);
    const end = atTime(day, 11, 0);

    await openHome(page);
    await signIn(page, FIRST_STUDENT);
    await filterResources(page, ROOM_FILTER);
    await selectResource(page, 'Study Room 302');
    const response = await submitReservation(page, start, end);

    expect(response.status()).toBe(201);
    await expect(page.getByRole('status')).toHaveText(SUCCESS_MESSAGE);
    // Earlier runs may have left other bookings for this seeded user, so look only at this window.
    const booking = (await bookingsInWindow(page, start, end)).filter({
      hasText: 'Study Room 302',
    });
    await expect(booking).toHaveCount(1);
    await expect(booking).toContainText('CONFIRMED');
  });

  test('student receives a conflict alert on double-booking', async ({ page }, testInfo) => {
    const day = openDay(testInfo, 1);
    const start = atTime(day, 14, 0);
    const end = atTime(day, 15, 0);

    await openHome(page);
    await signIn(page, FIRST_STUDENT);
    await filterResources(page, EQUIPMENT_FILTER);
    await selectResource(page, '3D Printer A');
    const first = await submitReservation(page, start, end);
    expect(first.status()).toBe(201);
    await expect(page.getByRole('status')).toHaveText(SUCCESS_MESSAGE);

    await signOut(page);
    await signIn(page, SECOND_STUDENT);
    await selectResource(page, '3D Printer A');
    const second = await submitReservation(page, start, end);

    expect(second.status()).toBe(409);
    await expect(page.getByRole('alert')).toHaveText(CONFLICT_MESSAGE);
    await expect(page.getByRole('status')).toHaveCount(0);
    await expect(await bookingsInWindow(page, start, end)).toHaveCount(0);
  });
});

async function openHome(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Reserve a study room');
  await expect(page.getByRole('button', { name: /Study Room 302/ })).toBeVisible();
}

function demoPassword(): string {
  const password = process.env.DEMO_USER_PASSWORD;
  if (!password) {
    throw new Error(
      'DEMO_USER_PASSWORD is not set. Export the password the demo accounts were seeded with.',
    );
  }
  return password;
}

async function signIn(page: Page, userId: string): Promise<void> {
  const form = page.getByRole('form', { name: 'Sign in' });
  const loaded = page.waitForResponse((response) => {
    return (
      response.request().method() === 'GET' &&
      response.ok() &&
      response.url().includes(`/reservations/user/${userId}`)
    );
  });
  await form.getByLabel('User ID').fill(userId);
  await form.getByLabel('Password').fill(demoPassword());
  await form.getByRole('button', { name: 'Sign in' }).click();
  await loaded;
  await expect(page.getByRole('region', { name: 'Account' })).toContainText(userId);
  await expect(myBookings(page).getByText('Loading reservations...')).toHaveCount(0);
}

async function signOut(page: Page): Promise<void> {
  await page
    .getByRole('region', { name: 'Account' })
    .getByRole('button', {
      name: 'Sign out',
    })
    .click();
  await expect(page.getByRole('form', { name: 'Sign in' })).toBeVisible();
}

async function filterResources(page: Page, filterName: string): Promise<void> {
  const filter = page.getByRole('group', { name: 'Resource type' }).getByRole('button', {
    name: filterName,
  });
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
}

async function selectResource(page: Page, resourceName: string): Promise<void> {
  await page.getByRole('button', { name: resourceNamePattern(resourceName) }).click();
  await expect(page.getByText(`Selected: ${resourceName}`)).toBeVisible();
}

// Returns the API response so the test can assert it and record the booking for cleanup.
async function submitReservation(page: Page, start: string, end: string): Promise<Response> {
  await fillDateTime(page.getByLabel('Start'), start);
  await fillDateTime(page.getByLabel('End'), end);
  const responded = page.waitForResponse((response) => {
    return (
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname.endsWith('/reservations')
    );
  });
  await page.getByRole('button', { name: 'Book resource' }).click();
  const response = await responded;
  if (response.status() === 201) {
    const body: unknown = await response.json();
    created.push(parseCreated(body));
  }
  return response;
}

function parseCreated(body: unknown): CreatedReservation {
  if (typeof body === 'object' && body !== null && 'id' in body && 'userId' in body) {
    const { id, userId } = body;
    if (typeof id === 'string' && typeof userId === 'string') {
      return { id, userId };
    }
  }
  throw new Error('POST /reservations returned an unexpected body.');
}

function myBookings(page: Page): Locator {
  return page.getByRole('region', { name: 'My Bookings' });
}

// The list renders each window with the browser's toLocaleString, so format it in the page.
async function bookingsInWindow(page: Page, start: string, end: string): Promise<Locator> {
  const label = await page.evaluate(
    ([from, to]: [string, string]): string =>
      `${new Date(from).toLocaleString()} – ${new Date(to).toLocaleString()}`,
    [start, end] as [string, string],
  );
  return myBookings(page).getByRole('listitem').filter({ hasText: label });
}

async function cancelCreated(
  request: APIRequestContext,
  reservations: readonly CreatedReservation[],
): Promise<void> {
  const tokens = new Map<string, string>();
  for (const reservation of reservations) {
    let token = tokens.get(reservation.userId);
    if (token === undefined) {
      token = await apiLogin(request, reservation.userId);
      tokens.set(reservation.userId, token);
    }
    const response = await request.patch(`${API_URL}/reservations/${reservation.id}/cancel`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    // 409 means it is already cancelled, which is the state cleanup wants.
    expect([200, 409], `cancel ${reservation.id}`).toContain(response.status());
  }
}

async function apiLogin(request: APIRequestContext, userId: string): Promise<string> {
  const response = await request.post(`${API_URL}/auth/login`, {
    data: { userId, password: demoPassword() },
  });
  expect(response.status(), `login ${userId} for cleanup`).toBe(200);
  const body: unknown = await response.json();
  if (typeof body === 'object' && body !== null && 'token' in body) {
    const { token } = body;
    if (typeof token === 'string') {
      return token;
    }
  }
  throw new Error('POST /auth/login returned an unexpected body.');
}

async function fillDateTime(field: Locator, value: string): Promise<void> {
  await field.fill(value);
  if ((await field.inputValue()) === value) {
    return;
  }

  await field.evaluate((element: HTMLInputElement, next: string): void => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (descriptor?.set === undefined) {
      throw new Error('Unable to set a date-time value.');
    }
    descriptor.set.call(element, next);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);

  if ((await field.inputValue()) !== value) {
    throw new Error(`Date-time field did not accept ${value}.`);
  }
}

// Each project and scenario gets its own calendar day so reruns and cross-browser
// projects do not collide on a shared database, even if an interrupted run skipped cleanup. The clock times stay
// 10:00 AM and 2:00 PM, matching the Gherkin scenarios.
function openDay(testInfo: TestInfo, scenario: number): Date {
  const projectShift = [...testInfo.project.name].reduce(
    (total, char) => total + char.charCodeAt(0),
    0,
  );
  const slot = (Math.floor(Date.now() / 1000) + projectShift + scenario * 17) % (20 * 365);
  const day = new Date();
  day.setHours(12, 0, 0, 0);
  day.setDate(day.getDate() + 1 + slot * 3);
  return day;
}

function atTime(day: Date, hours: number, minutes: number): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}T${pad(hours)}:${pad(minutes)}`;
}

function resourceNamePattern(resourceName: string): RegExp {
  const escaped = resourceName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}\\b`);
}
