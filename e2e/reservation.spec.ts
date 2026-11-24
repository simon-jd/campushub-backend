import { expect, type Locator, type Page, type TestInfo, test } from '@playwright/test';

const SUCCESS_MESSAGE = 'Reservation confirmed.';
const CONFLICT_MESSAGE = 'This resource is already reserved for the selected time window.';

// Study Rooms is the accessible name of the ROOM filter. Equipment filters EQUIPMENT.
const ROOM_FILTER = 'Study Rooms';
const EQUIPMENT_FILTER = 'Equipment';

test.describe('Campus Resource Reservation Engine', () => {
  test('student successfully reserves an available study room', async ({ page }, testInfo) => {
    const day = openDay(testInfo, 0);
    const studentId = studentIdFor(testInfo, 'room');

    await openHome(page);
    await chooseStudent(page, studentId);
    await filterResources(page, ROOM_FILTER);
    await selectResource(page, 'Study Room 302');
    await submitReservation(page, atTime(day, 10, 0), atTime(day, 11, 0));

    await expect(page.getByRole('status')).toHaveText(SUCCESS_MESSAGE);
    const booking = myBookings(page).getByRole('listitem').filter({ hasText: 'Study Room 302' });
    await expect(booking).toHaveCount(1);
    await expect(booking).toContainText('CONFIRMED');
  });

  test('student receives a conflict alert on double-booking', async ({ page }, testInfo) => {
    const day = openDay(testInfo, 1);
    const firstStudent = studentIdFor(testInfo, 'printer');
    const secondStudent = studentIdFor(testInfo, 'other');
    const start = atTime(day, 14, 0);
    const end = atTime(day, 15, 0);

    await openHome(page);
    await chooseStudent(page, firstStudent);
    await filterResources(page, EQUIPMENT_FILTER);
    await selectResource(page, '3D Printer A');
    await submitReservation(page, start, end);
    await expect(page.getByRole('status')).toHaveText(SUCCESS_MESSAGE);

    await chooseStudent(page, secondStudent);
    await selectResource(page, '3D Printer A');
    await submitReservation(page, start, end);

    await expect(page.getByRole('alert')).toHaveText(CONFLICT_MESSAGE);
    await expect(page.getByRole('status')).toHaveCount(0);
    const bookings = myBookings(page);
    await expect(bookings.getByText('No active reservations.')).toBeVisible();
    await expect(bookings.getByText('3D Printer A')).toHaveCount(0);
  });
});

async function openHome(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Reserve a study room');
  await expect(page.getByRole('button', { name: /Study Room 302/ })).toBeVisible();
}

async function chooseStudent(page: Page, studentId: string): Promise<void> {
  const loaded = page.waitForResponse((response) => {
    return (
      response.request().method() === 'GET' &&
      response.ok() &&
      response.url().includes(`/reservations/user/${studentId}`)
    );
  });
  await page.getByLabel('Student ID').fill(studentId);
  await loaded;
  await expect(myBookings(page).getByText('Loading reservations...')).toHaveCount(0);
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

async function submitReservation(page: Page, start: string, end: string): Promise<void> {
  await fillDateTime(page.getByLabel('Start'), start);
  await fillDateTime(page.getByLabel('End'), end);
  await page.getByRole('button', { name: 'Book resource' }).click();
}

function myBookings(page: Page): Locator {
  return page.getByRole('region', { name: 'My Bookings' });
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
// projects do not collide on a shared development database. The clock times stay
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

function studentIdFor(testInfo: TestInfo, role: string): string {
  // A new id each run keeps "My Bookings" limited to the reservation this test creates.
  const stamp = Math.floor(Date.now()).toString(36);
  return `e2e-${testInfo.project.name}-${role}-${stamp}`;
}

function resourceNamePattern(resourceName: string): RegExp {
  const escaped = resourceName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}\\b`);
}
