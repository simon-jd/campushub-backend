import type { AuthenticatedUser, UserRole } from '../types/reservation';

// The JWT payload this server issues. `sub` is the user's identifier (Reservation.userId).
export interface AccessTokenClaims {
  iss: 'campushub';
  sub: string;
  role: UserRole;
  iat: number;
  exp: number;
}

export interface IssuedToken {
  token: string;
  expiresAt: string;
}

// The caller identity the auth middleware stores on `response.locals` after verifying a token.
export interface Actor {
  userId: string;
  role: UserRole;
}

export interface AuthLocals extends Record<string, unknown> {
  actor: Actor;
}

export interface LoginSucceeded {
  kind: 'authenticated';
  user: AuthenticatedUser;
  token: IssuedToken;
}

export interface LoginRejected {
  kind: 'invalid_credentials';
}

export type LoginResult = LoginSucceeded | LoginRejected;

// Seed input: the plain password is hashed by the Service before anything is stored.
export interface SeedUser extends AuthenticatedUser {
  password: string;
}
