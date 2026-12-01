import type { ReactElement } from 'react';
import type { LoginRequest } from '../api/campushubApi';
import { useSignInForm } from '../hooks/useSignInForm';

export interface SignInFormProps {
  notice: string | null;
  onSignIn: (credentials: LoginRequest) => Promise<void>;
}

export function SignInForm({ notice, onSignIn }: SignInFormProps): ReactElement {
  const { userId, password, setUserId, setPassword, error, isSubmitting, submit } =
    useSignInForm(onSignIn);

  return (
    <form
      aria-label="Sign in"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="rounded-2xl border border-stone-300 bg-white p-5 shadow-sm"
    >
      <p className="text-xs font-semibold tracking-[0.16em] text-amber-800 uppercase">Account</p>
      <h2 className="mt-1 text-2xl text-stone-900">Sign in to book</h2>
      <p className="mt-2 text-sm text-stone-600">
        Sign in with your CampusHub account to reserve resources and manage your bookings.
      </p>

      {notice ? (
        <p role="status" className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {notice}
        </p>
      ) : null}

      <div className="mt-4 grid gap-3">
        <label className="grid gap-1 text-sm font-semibold text-stone-800">
          User ID
          <input
            value={userId}
            onChange={(event) => {
              setUserId(event.target.value);
            }}
            className="rounded-lg border border-stone-300 px-3 py-2 font-normal"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <label className="grid gap-1 text-sm font-semibold text-stone-800">
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
            className="rounded-lg border border-stone-300 px-3 py-2 font-normal"
            autoComplete="current-password"
          />
        </label>
      </div>

      {error ? (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="mt-4 rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-amber-50 disabled:opacity-60"
      >
        {isSubmitting ? 'Signing in...' : 'Sign in'}
      </button>
    </form>
  );
}
