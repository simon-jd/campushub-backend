import type {
  CreateReservationRequest,
  ReservationStatus,
  ResourceType,
} from '../types/reservation';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
}

export function isResourceType(value: unknown): value is ResourceType {
  return value === 'ROOM' || value === 'EQUIPMENT' || value === 'LAB';
}

export function isReservationStatus(value: unknown): value is ReservationStatus {
  return value === 'PENDING' || value === 'CONFIRMED' || value === 'CANCELLED';
}

// Query strings carry no types, so only the two literal spellings in the contract are accepted.
// Returns null for anything else; callers must compare against null, not rely on truthiness.
export function parseBooleanLiteral(value: unknown): boolean | null {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

// The pattern only fixes the shape; field ranges are checked numerically below. It uses no
// nested quantifiers (fractions are spelled out as alternatives) so it cannot backtrack
// catastrophically, which `security/detect-unsafe-regex` verifies.
const TIMESTAMP_SHAPE =
  /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(|\.\d|\.\d\d|\.\d\d\d)(Z|[+-](\d\d):(\d\d))$/;

export function isTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parts = TIMESTAMP_SHAPE.exec(value);
  if (!parts) return false;
  const [year, month, day, hour, minute, second] = parts.slice(1, 7).map(Number);
  const offsetHour = parts[9] === undefined ? 0 : Number(parts[9]);
  const offsetMinute = parts[10] === undefined ? 0 : Number(parts[10]);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined
  )
    return false;
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  if (hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) return false;
  if (day > daysInMonth(year, month)) return false;
  // Date.parse alone silently rolls dates such as February 30 into the next month.
  const date = new Date(value);
  return (
    Number.isFinite(date.getTime()) && date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999
  );
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

export function parseReservationInput(value: unknown): CreateReservationRequest | null {
  if (!isRecord(value)) return null;
  const fields = ['resourceId', 'userId', 'startTime', 'endTime'];
  if (
    Object.keys(value).length !== fields.length ||
    Object.keys(value).some((key: string): boolean => !fields.includes(key))
  )
    return null;
  const { resourceId, userId, startTime, endTime } = value;
  if (
    !isIdentifier(resourceId) ||
    !isIdentifier(userId) ||
    !isTimestamp(startTime) ||
    !isTimestamp(endTime)
  )
    return null;
  if (Date.parse(startTime) >= Date.parse(endTime)) return null;
  return { resourceId, userId, startTime, endTime };
}
