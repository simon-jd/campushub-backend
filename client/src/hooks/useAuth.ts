import { useEffect, useState } from 'react';
import {
  login,
  logout,
  onUnauthorized,
  type AuthenticatedUser,
  type LoginRequest,
} from '../api/campushubApi';

export const SESSION_EXPIRED_MESSAGE = 'Your session has ended. Sign in again to continue.';

export interface AuthState {
  user: AuthenticatedUser | null;
  // Explains why the user was signed out without asking to be, such as an expired token.
  notice: string | null;
  signIn: (credentials: LoginRequest) => Promise<void>;
  signOut: () => void;
}

export function useAuth(): AuthState {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(
    () =>
      onUnauthorized(() => {
        setUser(null);
        setNotice(SESSION_EXPIRED_MESSAGE);
      }),
    [],
  );

  async function signIn(credentials: LoginRequest): Promise<void> {
    const session = await login(credentials);
    setNotice(null);
    setUser(session.user);
  }

  function signOut(): void {
    logout();
    setNotice(null);
    setUser(null);
  }

  return { user, notice, signIn, signOut };
}
