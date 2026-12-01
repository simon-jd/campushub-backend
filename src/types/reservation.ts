// Derived from docs/openapi.json. Keep this file free of runtime logic.
export type ResourceType = 'ROOM' | 'EQUIPMENT' | 'LAB';
export type ReservationStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED';
// The statuses a reservation can be moved to after creation. CANCELLED is terminal.
export type ReservationTransition = 'CONFIRMED' | 'CANCELLED';
// STUDENT may book, list and cancel only their own reservations; ADMIN may also confirm.
export type UserRole = 'STUDENT' | 'ADMIN';

export interface User {
  id: string;
  name: string;
}

export interface LoginRequest {
  userId: string;
  password: string;
}

export interface AuthenticatedUser extends User {
  role: UserRole;
}

export interface LoginResponse {
  token: string;
  tokenType: 'Bearer';
  expiresAt: string;
  user: AuthenticatedUser;
}

export interface Resource {
  id: string;
  name: string;
  type: ResourceType;
  location: string;
  isAvailable: boolean;
}

export interface CreateReservationRequest {
  resourceId: string;
  userId: string;
  startTime: string;
  endTime: string;
}

export interface Reservation extends CreateReservationRequest {
  id: string;
  status: ReservationStatus;
}

export interface ErrorResponse {
  code:
    | 'VALIDATION_ERROR'
    | 'RESOURCE_NOT_FOUND'
    | 'RESOURCE_UNAVAILABLE'
    | 'DOUBLE_BOOKING'
    | 'RESERVATION_NOT_FOUND'
    | 'INVALID_STATE_TRANSITION'
    | 'NOT_FOUND'
    | 'PAYLOAD_TOO_LARGE'
    | 'UNSUPPORTED_MEDIA_TYPE'
    | 'UNAUTHORIZED'
    | 'INVALID_CREDENTIALS'
    | 'FORBIDDEN'
    | 'INTERNAL_ERROR';
  message: string;
}
