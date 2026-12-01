import { json, Router } from 'express';
import { loginController } from '../controllers/auth.controller';
import { rejectUnsafeInput } from '../middleware/sanitize';

export const authRouter = Router();
authRouter.post(
  '/auth/login',
  json({ limit: '16kb', inflate: false }),
  rejectUnsafeInput,
  loginController,
);
