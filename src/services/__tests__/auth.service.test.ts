import type { AuthConfig } from '../../config/auth';
import { UserModel } from '../../models/User.model';
import { TEST_JWT_SECRET } from '../../test/auth';
import { hashPassword, login, seedUsers } from '../auth.service';
import { verifyAccessToken } from '../token.service';

// The auth Service stores only salted scrypt hashes and answers unknown users and wrong passwords
// identically. These tests read the stored documents directly to prove no plain password lands.
const CONFIG: AuthConfig = { jwtSecret: TEST_JWT_SECRET, tokenTtlSeconds: 3600 };
const PASSWORD = 'correct horse battery staple';
const HASH_FORMAT = /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/;

async function storedHash(id: string): Promise<string> {
  const document = await UserModel.findOne({ id: { $eq: id } })
    .orFail()
    .exec();
  return document.passwordHash;
}

describe('seedUsers', () => {
  it('returns only the public user fields', async () => {
    const seeded = await seedUsers([
      { id: 'alice', name: 'Alice Student', role: 'STUDENT', password: PASSWORD },
      { id: 'staff-1', name: 'Front Desk', role: 'ADMIN', password: PASSWORD },
    ]);

    expect(seeded).toEqual([
      { id: 'alice', name: 'Alice Student', role: 'STUDENT' },
      { id: 'staff-1', name: 'Front Desk', role: 'ADMIN' },
    ]);
  });

  it('stores a salted scrypt hash, never the password itself', async () => {
    await seedUsers([{ id: 'alice', name: 'Alice', role: 'STUDENT', password: PASSWORD }]);

    const raw = await UserModel.collection.findOne({ id: 'alice' });

    expect(raw).not.toBeNull();
    expect(Object.keys(raw ?? {}).sort()).toEqual(['_id', 'id', 'name', 'passwordHash', 'role']);
    expect(await storedHash('alice')).toMatch(HASH_FORMAT);
    expect(JSON.stringify(raw)).not.toContain(PASSWORD);
  });

  it('salts each hash, so two users with one password store different hashes', async () => {
    await seedUsers([
      { id: 'alice', name: 'Alice', role: 'STUDENT', password: PASSWORD },
      { id: 'bob', name: 'Bob', role: 'STUDENT', password: PASSWORD },
    ]);

    expect(await storedHash('alice')).not.toBe(await storedHash('bob'));
  });

  it('upserts by id and re-hashes on reseed, so the old password stops working', async () => {
    await seedUsers([{ id: 'alice', name: 'Alice', role: 'STUDENT', password: PASSWORD }]);
    const firstHash = await storedHash('alice');

    await seedUsers([
      { id: 'alice', name: 'Alice B.', role: 'ADMIN', password: 'a new password!' },
    ]);

    expect(await UserModel.countDocuments({ id: { $eq: 'alice' } })).toBe(1);
    expect(await storedHash('alice')).not.toBe(firstHash);
    expect((await login({ userId: 'alice', password: PASSWORD }, CONFIG)).kind).toBe(
      'invalid_credentials',
    );
    const relogin = await login({ userId: 'alice', password: 'a new password!' }, CONFIG);
    expect(relogin.kind === 'authenticated' ? relogin.user : null).toEqual({
      id: 'alice',
      name: 'Alice B.',
      role: 'ADMIN',
    });
  });

  it.each(['has space', '', '{"$ne":null}'])('rejects the invalid user id %j', async (id) => {
    await expect(
      seedUsers([{ id, name: 'Eve', role: 'STUDENT', password: PASSWORD }]),
    ).rejects.toThrow();
    expect(await UserModel.countDocuments()).toBe(0);
  });
});

describe('hashPassword', () => {
  it('uses a fresh salt every time', async () => {
    const [first, second] = await Promise.all([hashPassword(PASSWORD), hashPassword(PASSWORD)]);

    expect(first).toMatch(HASH_FORMAT);
    expect(second).toMatch(HASH_FORMAT);
    expect(first).not.toBe(second);
  });
});

describe('login', () => {
  beforeEach(async () => {
    await seedUsers([
      { id: 'alice', name: 'Alice', role: 'STUDENT', password: PASSWORD },
      { id: 'staff-1', name: 'Front Desk', role: 'ADMIN', password: PASSWORD },
    ]);
  });

  it('authenticates the right password and issues a token for that user and role', async () => {
    const now = Date.now();
    const result = await login({ userId: 'staff-1', password: PASSWORD }, CONFIG);

    expect(result.kind).toBe('authenticated');
    if (result.kind !== 'authenticated') return;
    expect(result.user).toEqual({ id: 'staff-1', name: 'Front Desk', role: 'ADMIN' });
    const claims = verifyAccessToken(result.token.token, TEST_JWT_SECRET);
    expect(claims).toMatchObject({ iss: 'campushub', sub: 'staff-1', role: 'ADMIN' });
    expect(claims?.exp).toBe((claims?.iat ?? 0) + 3600);
    expect(Date.parse(result.token.expiresAt)).toBeGreaterThanOrEqual(
      Math.floor(now / 1000) * 1000 + 3_600_000,
    );
  });

  it('rejects a wrong password', async () => {
    expect(await login({ userId: 'alice', password: 'wrong password' }, CONFIG)).toEqual({
      kind: 'invalid_credentials',
    });
  });

  it('rejects an unknown user with the same result as a wrong password', async () => {
    expect(await login({ userId: 'mallory', password: PASSWORD }, CONFIG)).toEqual({
      kind: 'invalid_credentials',
    });
  });

  it('does not let one user’s password unlock another account', async () => {
    await seedUsers([{ id: 'bob', name: 'Bob', role: 'STUDENT', password: 'bobs own password' }]);

    expect((await login({ userId: 'bob', password: PASSWORD }, CONFIG)).kind).toBe(
      'invalid_credentials',
    );
  });

  it('treats an operator-shaped userId as a literal identifier', async () => {
    expect((await login({ userId: '{"$ne":null}', password: PASSWORD }, CONFIG)).kind).toBe(
      'invalid_credentials',
    );
  });

  it.each([
    ['an unknown hash scheme', `bcrypt:${'00'.repeat(16)}:${'00'.repeat(64)}`],
    ['a truncated hash', 'scrypt:abcd'],
    ['a key of the wrong length', `scrypt:${'00'.repeat(16)}:abcd`],
  ])('fails closed when the stored hash has %s', async (_label, passwordHash) => {
    await UserModel.updateOne({ id: { $eq: 'alice' } }, { passwordHash }).exec();

    expect((await login({ userId: 'alice', password: PASSWORD }, CONFIG)).kind).toBe(
      'invalid_credentials',
    );
  });
});
