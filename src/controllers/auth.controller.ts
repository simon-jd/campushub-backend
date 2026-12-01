import type { Request, Response } from 'express';
import { loadAuthConfig } from '../config/auth';
import { login } from '../services/auth.service';
import type { ErrorResponse, LoginResponse } from '../types/reservation';
import { parseLoginInput } from '../validation/auth.validation';

export async function loginController(
  request: Request<Record<string, string>, LoginResponse | ErrorResponse, unknown>,
  response: Response<LoginResponse | ErrorResponse>,
): Promise<void> {
  if (!request.is('application/json')) {
    response
      .status(415)
      .json({ code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type must be application/json.' });
    return;
  }
  const input = parseLoginInput(request.body);
  if (!input || Object.keys(request.query).length > 0) {
    response.status(400).json({
      code: 'VALIDATION_ERROR',
      message: 'Provide only userId and password; userId must be a valid identifier.',
    });
    return;
  }
  const result = await login(input, loadAuthConfig(process.env));
  if (result.kind === 'invalid_credentials') {
    // One message for unknown users and wrong passwords, so accounts cannot be enumerated.
    response
      .status(401)
      .json({ code: 'INVALID_CREDENTIALS', message: 'The user ID or password is incorrect.' });
    return;
  }
  response.status(200).set('Cache-Control', 'no-store').json({
    token: result.token.token,
    tokenType: 'Bearer',
    expiresAt: result.token.expiresAt,
    user: result.user,
  });
}
