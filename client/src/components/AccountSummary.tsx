import type { ReactElement } from 'react';
import type { AuthenticatedUser } from '../api/campushubApi';

export interface AccountSummaryProps {
  user: AuthenticatedUser;
  onSignOut: () => void;
}

export function AccountSummary({ user, onSignOut }: AccountSummaryProps): ReactElement {
  return (
    <section
      aria-label="Account"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-300 bg-white p-5 shadow-sm"
    >
      <div>
        <p className="text-xs font-semibold tracking-[0.16em] text-amber-800 uppercase">
          Signed in
        </p>
        <p className="mt-1 text-lg font-semibold text-stone-900">{user.name}</p>
        <p className="text-sm text-stone-600">
          {user.id} · {user.role === 'ADMIN' ? 'Administrator' : 'Student'}
        </p>
      </div>
      <button
        type="button"
        onClick={onSignOut}
        className="rounded-full border border-stone-400 px-3 py-1 text-sm font-semibold text-stone-800"
      >
        Sign out
      </button>
    </section>
  );
}
