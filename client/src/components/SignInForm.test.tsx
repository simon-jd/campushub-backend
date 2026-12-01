import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/campushubApi';
import { SignInForm } from './SignInForm';

describe('SignInForm', () => {
  it('validates the user ID and password before submitting', async () => {
    const user = userEvent.setup();
    const onSignIn = vi.fn();
    render(<SignInForm notice={null} onSignIn={onSignIn} />);

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your user ID');

    await user.type(screen.getByLabelText('User ID'), 'student-a');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your password.');
    expect(onSignIn).not.toHaveBeenCalled();
  });

  it('submits trimmed credentials and masks the password field', async () => {
    const user = userEvent.setup();
    const onSignIn = vi.fn().mockResolvedValue(undefined);
    render(<SignInForm notice={null} onSignIn={onSignIn} />);

    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    await user.type(screen.getByLabelText('User ID'), '  student-a ');
    await user.type(screen.getByLabelText('Password'), 'correct horse battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(onSignIn).toHaveBeenCalledWith({
        userId: 'student-a',
        password: 'correct horse battery',
      });
    });
  });

  it('shows the login failure message and the session notice', async () => {
    const user = userEvent.setup();
    const onSignIn = vi
      .fn()
      .mockRejectedValue(
        new ApiError(401, 'INVALID_CREDENTIALS', 'The user ID or password is incorrect.'),
      );
    render(<SignInForm notice="Your session has ended." onSignIn={onSignIn} />);

    expect(screen.getByRole('status')).toHaveTextContent('Your session has ended.');
    await user.type(screen.getByLabelText('User ID'), 'student-a');
    await user.type(screen.getByLabelText('Password'), 'wrong password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The user ID or password is incorrect.',
    );
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });
});
