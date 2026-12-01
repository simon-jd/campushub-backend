import type { Actor } from '../interfaces/auth.interface';
import type { LoginRequest } from '../types/reservation';
import { isIdentifier, isRecord } from './reservation.validation';

const LOGIN_FIELDS = ['userId', 'password'];

export function parseLoginInput(value: unknown): LoginRequest | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  if (
    keys.length !== LOGIN_FIELDS.length ||
    keys.some((key: string): boolean => !LOGIN_FIELDS.includes(key))
  )
    return null;
  const { userId, password } = value;
  // The upper bound keeps scrypt's input small; scrypt cost is otherwise attacker-controlled.
  if (!isIdentifier(userId) || typeof password !== 'string') return null;
  if (password.length < 1 || password.length > 128) return null;
  return { userId, password };
}

export function isActor(value: unknown): value is Actor {
  return (
    isRecord(value) &&
    isIdentifier(value.userId) &&
    (value.role === 'STUDENT' || value.role === 'ADMIN')
  );
}

// Controllers behind requireAuth read the caller through this guard. A missing actor means a
// route was mounted without the middleware, which must fail closed (500), never run anonymously.
export function readActor(locals: unknown): Actor {
  const actor = isRecord(locals) ? locals.actor : undefined;
  if (!isActor(actor)) throw new Error('Route reached without an authenticated actor.');
  return actor;
}
