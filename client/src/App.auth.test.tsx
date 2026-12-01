import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logout, type LoginResponse, type Resource } from './api/campushubApi';
import App from './App';
import { SESSION_EXPIRED_MESSAGE } from './hooks/useAuth';

// Unlike App.test.tsx, this suite keeps the real API module and fakes only the HTTP client, so it
// covers the in-memory token, the Authorization header, and the 401 sign-out path end to end.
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

const room: Resource = {
  id: '000000000000000000000101',
  name: 'Study Room 302',
  type: 'ROOM',
  location: 'Library, Floor 3',
  isAvailable: true,
};

const session: LoginResponse = {
  token: 'header.payload.signature',
  tokenType: 'Bearer',
  expiresAt: '2026-10-27T18:00:00.000Z',
  user: { id: 'student-a', name: 'Student A', role: 'STUDENT' },
};

const bearer = { headers: { Authorization: `Bearer ${session.token}` } };

function unauthorized(): unknown {
  return {
    isAxiosError: true,
    response: {
      status: 401,
      data: { code: 'UNAUTHORIZED', message: 'A valid bearer token is required.' },
    },
  };
}

async function submitCredentials(user: UserEvent): Promise<void> {
  const form = screen.getByRole('form', { name: 'Sign in' });
  await user.type(within(form).getByLabelText('User ID'), session.user.id);
  await user.type(within(form).getByLabelText('Password'), 'correct horse battery');
  await user.click(within(form).getByRole('button', { name: 'Sign in' }));
}

async function signIn(user: UserEvent): Promise<void> {
  await submitCredentials(user);
  await screen.findByRole('region', { name: 'Account' });
}

describe('App authentication', () => {
  beforeEach(() => {
    http.get.mockReset();
    http.post.mockReset();
    http.patch.mockReset();
    http.post.mockImplementation((url: string) =>
      url === '/auth/login'
        ? Promise.resolve({ data: session })
        : Promise.reject(new Error(`Unexpected POST ${url}`)),
    );
  });

  afterEach(() => {
    logout();
  });

  it('sends the bearer token on reservation requests but not on the public catalog', async () => {
    const user = userEvent.setup();
    http.get.mockImplementation((url: string) =>
      Promise.resolve({ data: url === '/resources' ? [room] : [] }),
    );
    render(<App />);
    await screen.findByRole('heading', { name: 'Study Room 302' });

    await signIn(user);

    await screen.findByText('No active reservations.');
    expect(http.get).toHaveBeenCalledWith('/resources', { params: {} });
    expect(http.get).toHaveBeenCalledWith('/reservations/user/student-a', bearer);
  });

  it('signs the user out with a message when a reservation call returns 401', async () => {
    const user = userEvent.setup();
    http.get.mockImplementation((url: string) =>
      url === '/resources' ? Promise.resolve({ data: [room] }) : Promise.reject(unauthorized()),
    );
    render(<App />);
    await screen.findByRole('heading', { name: 'Study Room 302' });

    await submitCredentials(user);

    expect(await screen.findByRole('status')).toHaveTextContent(SESSION_EXPIRED_MESSAGE);
    expect(screen.getByRole('form', { name: 'Sign in' })).toBeInTheDocument();
    expect(http.get).toHaveBeenCalledWith('/reservations/user/student-a', bearer);
    expect(screen.queryByRole('region', { name: 'Account' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Book resource' })).not.toBeInTheDocument();
  });

  it('drops the session when a booking is rejected as unauthorized', async () => {
    const user = userEvent.setup();
    http.get.mockImplementation((url: string) =>
      Promise.resolve({ data: url === '/resources' ? [room] : [] }),
    );
    render(<App />);
    await screen.findByRole('heading', { name: 'Study Room 302' });
    await signIn(user);
    await screen.findByText('No active reservations.');
    http.post.mockRejectedValueOnce(unauthorized());

    await user.click(screen.getByRole('button', { name: /Study Room 302/ }));
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '2026-10-27T10:00' } });
    fireEvent.change(screen.getByLabelText('End'), { target: { value: '2026-10-27T11:00' } });
    await user.click(screen.getByRole('button', { name: 'Book resource' }));

    await waitFor(() => {
      expect(screen.getByRole('form', { name: 'Sign in' })).toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent(SESSION_EXPIRED_MESSAGE);
    expect(http.post).toHaveBeenLastCalledWith(
      '/reservations',
      expect.objectContaining({ resourceId: room.id, userId: 'student-a' }),
      bearer,
    );

    // The token is gone, so a fresh sign-in is required before any reservation call.
    http.get.mockClear();
    await signIn(user);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await screen.findByText('No active reservations.');
    expect(http.get).toHaveBeenCalledWith('/reservations/user/student-a', bearer);
  });
});
