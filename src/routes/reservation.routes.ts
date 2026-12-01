import { json, Router } from 'express';
import {
  cancelReservationController,
  confirmReservationController,
  createReservationController,
  listUserReservationsController,
} from '../controllers/reservation.controller';
import { requireAuth, requireRole, requireSelfOrAdmin } from '../middleware/auth';
import { rejectUnsafeInput } from '../middleware/sanitize';

// rejectUnsafeInput runs on every route that reads a query string or body, after the JSON parser
// where there is one. Every reservation route requires a verified bearer token (Lab 10). Ownership rules:
// create - the body's userId must be the caller (checked in the Controller after parsing);
// list   - the :userId must be the caller, or the caller is an ADMIN;
// cancel - the reservation must belong to the caller, or the caller is an ADMIN (Service);
// confirm - ADMIN only.
export const reservationRouter = Router();
reservationRouter.post(
  '/reservations',
  requireAuth,
  json({ limit: '16kb', inflate: false }),
  rejectUnsafeInput,
  createReservationController,
);
reservationRouter.get(
  '/reservations/user/:userId',
  requireAuth,
  rejectUnsafeInput,
  requireSelfOrAdmin,
  listUserReservationsController,
);
// Status transitions carry no request body, so no JSON parser is mounted on these routes.
reservationRouter.patch(
  '/reservations/:id/cancel',
  requireAuth,
  rejectUnsafeInput,
  cancelReservationController,
);
reservationRouter.patch(
  '/reservations/:id/confirm',
  requireAuth,
  requireRole('ADMIN'),
  rejectUnsafeInput,
  confirmReservationController,
);
