import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  cancelReservation,
  createReservation,
  fetchResources,
  fetchUserReservations,
  login,
  logout,
  onUnauthorized,
  type LoginResponse,
} from './campushubApi';

const http = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}));

vi.mock('axios', () => ({
  default: {
    create: () => http,
    isAxiosError: (error: unknown): boolean =>
      typeof error === 'object' && error !== null && 'isAxiosError' in error,
  },
}));

const reservation = {
  id: '000000000000000000000201',
  resourceId: '000000000000000000000101',
  userId: 'user-456',
  startTime: '2026-10-01T10:00:00.000Z',
  endTime: '2026-10-01T11:00:00.000Z',
  status: 'CONFIRMED' as const,
};

const session: LoginResponse = {
  token: 'header.payload.signature',
  tokenType: 'Bearer',
  expiresAt: '2026-10-01T11:00:00.000Z',
  user: { id: 'user-456', name: 'Demo Student', role: 'STUDENT' },
};

const authHeaders = { headers: { Authorization: `Bearer ${session.token}` } };

function unauthorized(): unknown {
  return {
    isAxiosError: true,
    response: {
      status: 401,
      data: { code: 'UNAUTHORIZED', message: 'A valid bearer token is required.' },
    },
  };
}

async function signIn(): Promise<void> {
  http.post.mockResolvedValueOnce({ data: session });
  await login({ userId: 'user-456', password: 'correct horse battery' });
}

describe('campushubApi', () => {
  beforeEach(() => {
    http.get.mockReset();
    http.post.mockReset();
    http.patch.mockReset();
  });

  afterEach(() => {
    logout();
  });

  it('loads the resource catalog and forwards an optional type filter', async () => {
    http.get.mockResolvedValue({ data: [] });

    await fetchResources();
    await fetchResources('LAB');

    expect(http.get).toHaveBeenNthCalledWith(1, '/resources', { params: {} });
    expect(http.get).toHaveBeenNthCalledWith(2, '/resources', { params: { type: 'LAB' } });
  });

  it('logs in with the contract body and returns the session', async () => {
    http.post.mockResolvedValueOnce({ data: session });

    await expect(login({ userId: 'user-456', password: 'correct horse battery' })).resolves.toEqual(
      session,
    );
    expect(http.post).toHaveBeenCalledWith('/auth/login', {
      userId: 'user-456',
      password: 'correct horse battery',
    });
  });

  it('turns rejected credentials into an ApiError and keeps no session', async () => {
    http.post.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 401,
        data: { code: 'INVALID_CREDENTIALS', message: 'The user ID or password is incorrect.' },
      },
    });

    await expect(login({ userId: 'user-456', password: 'wrong password' })).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'The user ID or password is incorrect.',
    });
    await expect(fetchUserReservations('user-456')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });
    expect(http.get).not.toHaveBeenCalled();
  });

  it('refuses reservation calls before sign-in without sending them', async () => {
    await expect(cancelReservation(reservation.id)).rejects.toBeInstanceOf(ApiError);
    expect(http.patch).not.toHaveBeenCalled();
  });

  it('creates a reservation with the contract body and bearer token', async () => {
    await signIn();
    http.post.mockResolvedValue({ data: reservation });
    const payload = {
      resourceId: reservation.resourceId,
      userId: reservation.userId,
      startTime: reservation.startTime,
      endTime: reservation.endTime,
    };

    await expect(createReservation(payload)).resolves.toEqual(reservation);
    expect(http.post).toHaveBeenLastCalledWith('/reservations', payload, authHeaders);
  });

  it('loads and cancels reservations for a student with the bearer token', async () => {
    await signIn();
    http.get.mockResolvedValue({ data: [reservation] });
    http.patch.mockResolvedValue({ data: { ...reservation, status: 'CANCELLED' } });

    await expect(fetchUserReservations('user-456')).resolves.toEqual([reservation]);
    await cancelReservation(reservation.id);

    expect(http.get).toHaveBeenCalledWith('/reservations/user/user-456', authHeaders);
    expect(http.patch).toHaveBeenCalledWith(
      `/reservations/${reservation.id}/cancel`,
      undefined,
      authHeaders,
    );
  });

  it('does not send the token to the public catalog', async () => {
    await signIn();
    http.get.mockResolvedValue({ data: [] });

    await fetchResources();

    expect(http.get).toHaveBeenCalledWith('/resources', { params: {} });
  });

  it('drops the session and notifies listeners on a 401', async () => {
    await signIn();
    const listener = vi.fn();
    const unsubscribe = onUnauthorized(listener);
    http.get.mockRejectedValueOnce(unauthorized());

    await expect(fetchUserReservations('user-456')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });
    expect(listener).toHaveBeenCalledTimes(1);

    await expect(cancelReservation(reservation.id)).rejects.toMatchObject({ status: 401 });
    expect(http.patch).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('ignores a late 401 from a session that was already replaced', async () => {
    await signIn();
    const listener = vi.fn();
    const unsubscribe = onUnauthorized(listener);
    let fail: (reason: unknown) => void = () => {};
    http.get.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    const stale = fetchUserReservations('user-456');
    await signIn();
    fail(unauthorized());

    await expect(stale).rejects.toMatchObject({ status: 401 });
    expect(listener).not.toHaveBeenCalled();
    http.get.mockResolvedValueOnce({ data: [] });
    await expect(fetchUserReservations('user-456')).resolves.toEqual([]);
    unsubscribe();
  });

  it('turns a 409 double-booking response into an ApiError', async () => {
    await signIn();
    http.post.mockRejectedValue({
      isAxiosError: true,
      response: {
        status: 409,
        data: {
          code: 'DOUBLE_BOOKING',
          message: 'Resource is already reserved for this time slot.',
        },
      },
    });

    await expect(
      createReservation({
        resourceId: reservation.resourceId,
        userId: reservation.userId,
        startTime: reservation.startTime,
        endTime: reservation.endTime,
      }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
      code: 'DOUBLE_BOOKING',
      message: 'Resource is already reserved for this time slot.',
    });
    await expect(
      createReservation({
        resourceId: reservation.resourceId,
        userId: reservation.userId,
        startTime: reservation.startTime,
        endTime: reservation.endTime,
      }),
    ).rejects.toBeInstanceOf(ApiError);
  });
});
