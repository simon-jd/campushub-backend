import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { AuthConfig } from '../config/auth';
import type { LoginResult, SeedUser } from '../interfaces/auth.interface';
import { UserModel } from '../models/User.model';
import type { AuthenticatedUser, LoginRequest } from '../types/reservation';
import { signAccessToken } from './token.service';

const KEY_LENGTH = 64;
const SALT_BYTES = 16;
// Compared against when the user does not exist, so an unknown userId costs the same scrypt work
// as a wrong password and response timing does not reveal which accounts exist.
const DUMMY_HASH = `scrypt:${'00'.repeat(SALT_BYTES)}:${'00'.repeat(KEY_LENGTH)}`;

export async function login(input: LoginRequest, config: AuthConfig): Promise<LoginResult> {
  // `id` is validated as an identifier string before it reaches this query, and the schema
  // disables casting, so an operator object can never become the filter value.
  const user = await UserModel.findOne({ id: { $eq: input.userId } }).exec();
  const matches = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (user === null || !matches) return { kind: 'invalid_credentials' };
  return {
    kind: 'authenticated',
    user: { id: user.id, name: user.name, role: user.role },
    token: signAccessToken(user.id, user.role, config),
  };
}

// Upserting by id keeps demo accounts stable across reseeds; each run re-hashes with a new salt.
export async function seedUsers(users: readonly SeedUser[]): Promise<AuthenticatedUser[]> {
  const seeded: AuthenticatedUser[] = [];
  for (const { password, ...user } of users) {
    const document = await UserModel.findOneAndUpdate(
      { id: { $eq: user.id } },
      { ...user, passwordHash: await hashPassword(password) },
      { upsert: true, returnDocument: 'after', runValidators: true },
    )
      .orFail()
      .exec();
    seeded.push({ id: document.id, name: document.name, role: document.role });
  }
  return seeded;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(password, salt);
  return `scrypt:${salt.toString('hex')}:${key.toString('hex')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split(':');
  if (scheme !== 'scrypt' || saltHex === undefined || keyHex === undefined) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await deriveKey(password, Buffer.from(saltHex, 'hex'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject): void => {
    scrypt(password, salt, KEY_LENGTH, (error: Error | null, key: Buffer): void => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
