import axios from 'axios';

// Type-only imports share the backend contract without bundling server code.
import type {
  CreateReservationRequest as CreateReservationDTO,
  LoginRequest,
  LoginResponse,
  Reservation,
  Resource,
} from '../../../src/types/reservation';
export type {
  AuthenticatedUser,
  CreateReservationRequest as CreateReservationDTO,
  LoginRequest,
  LoginResponse,
  Reservation,
  ReservationStatus,
  Resource,
  ResourceType,
  UserRole,
} from '../../../src/types/reservation';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

interface ResourceQuery {
  type?: string;
}

interface AuthRequestConfig {
  headers: { Authorization: string };
}

interface AuthorizedRequest {
  generation: number;
  config: AuthRequestConfig;
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api/v1',
  headers: { Accept: 'application/json' },
});

function isErrorBody(value: unknown): value is { code: string; message: string } {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const body = value as { code?: unknown; message?: unknown };
  return typeof body.code === 'string' && typeof body.message === 'string';
}

function toApiError(error: unknown): ApiError {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 0;
    const data: unknown = error.response?.data;
    if (isErrorBody(data)) {
      return new ApiError(status, data.code, data.message);
    }
    return new ApiError(status, 'INTERNAL_ERROR', 'The request failed.');
  }
  return new ApiError(0, 'INTERNAL_ERROR', 'The request failed.');
}

async function readData<T>(request: Promise<{ data: T }>): Promise<T> {
  try {
    const response = await request;
    return response.data;
  } catch (error: unknown) {
    throw toApiError(error);
  }
}

// The bearer token lives only in this module's memory, never in localStorage or cookies, so a
// script injected into the page cannot read it from storage and a reload signs the user out.
let accessToken: string | null = null;
// Bumped whenever the session starts or ends. Two logins can yield the same token string, so
// the generation, not the token, identifies which session a request belonged to.
let sessionGeneration = 0;
const unauthorizedListeners = new Set<() => void>();

// Registers a callback for a 401 on an authenticated call. Returns the unsubscribe function.
export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function endSession(): void {
  accessToken = null;
  sessionGeneration += 1;
}

export function logout(): void {
  endSession();
}

function authorize(): AuthorizedRequest {
  if (accessToken === null) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Sign in to continue.');
  }
  return {
    generation: sessionGeneration,
    config: { headers: { Authorization: `Bearer ${accessToken}` } },
  };
}

async function readAuthorizedData<T>(
  send: (config: AuthRequestConfig) => Promise<{ data: T }>,
): Promise<T> {
  const { generation, config } = authorize();
  try {
    return await readData(send(config));
  } catch (error: unknown) {
    // Only drop the session the failed request used: a late 401 from before a sign-out or a
    // new sign-in must not end the current session.
    if (error instanceof ApiError && error.status === 401 && generation === sessionGeneration) {
      endSession();
      for (const listener of unauthorizedListeners) {
        listener();
      }
    }
    throw error;
  }
}

const USER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function isUserId(value: string): boolean {
  return USER_ID_PATTERN.test(value);
}

export function describeApiError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message !== '') {
    return error.message;
  }
  return fallback;
}

export function fetchResources(type?: string): Promise<Resource[]> {
  const params: ResourceQuery = {};
  if (type !== undefined && type !== '') {
    params.type = type;
  }
  return readData(api.get<Resource[]>('/resources', { params }));
}

// Stores the returned token in memory for later reservation calls.
export async function login(credentials: LoginRequest): Promise<LoginResponse> {
  endSession();
  const generation = sessionGeneration;
  const session = await readData(api.post<LoginResponse>('/auth/login', credentials));
  // A sign-out or newer sign-in while this request was in flight wins over this response.
  if (generation !== sessionGeneration) {
    throw new ApiError(0, 'INTERNAL_ERROR', 'Sign-in was interrupted. Try again.');
  }
  accessToken = session.token;
  return session;
}

export function createReservation(payload: CreateReservationDTO): Promise<Reservation> {
  return readAuthorizedData((config) => api.post<Reservation>('/reservations', payload, config));
}

export function fetchUserReservations(userId: string): Promise<Reservation[]> {
  return readAuthorizedData((config) =>
    api.get<Reservation[]>(`/reservations/user/${encodeURIComponent(userId)}`, config),
  );
}

export function cancelReservation(reservationId: string): Promise<Reservation> {
  return readAuthorizedData((config) =>
    api.patch<Reservation>(
      `/reservations/${encodeURIComponent(reservationId)}/cancel`,
      undefined,
      config,
    ),
  );
}
