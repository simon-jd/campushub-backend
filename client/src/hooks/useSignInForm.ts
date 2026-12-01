import { useState } from 'react';
import { describeApiError, isUserId, type LoginRequest } from '../api/campushubApi';

export interface SignInFormState {
  userId: string;
  password: string;
  setUserId: (value: string) => void;
  setPassword: (value: string) => void;
  error: string | null;
  isSubmitting: boolean;
  submit: () => Promise<void>;
}

export function useSignInForm(
  onSignIn: (credentials: LoginRequest) => Promise<void>,
): SignInFormState {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(): Promise<void> {
    const trimmedId = userId.trim();
    if (!isUserId(trimmedId)) {
      setError('Enter your user ID using letters, numbers, hyphens, or underscores.');
      return;
    }
    if (password === '') {
      setError('Enter your password.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await onSignIn({ userId: trimmedId, password });
    } catch (caught: unknown) {
      // INVALID_CREDENTIALS carries the server's deliberately generic message.
      setError(describeApiError(caught, 'Sign-in failed. Try again.'));
      setPassword('');
    } finally {
      setIsSubmitting(false);
    }
  }

  return { userId, password, setUserId, setPassword, error, isSubmitting, submit };
}
