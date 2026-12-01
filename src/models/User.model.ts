import { model, Schema } from 'mongoose';
import type { HydratedDocument } from 'mongoose';
import type { UserRole } from '../types/reservation';
import { isIdentifier } from '../validation/reservation.validation';

// Stored fields only. `id` is the student identifier used as Reservation.userId. The password
// is stored only as a salted scrypt hash and never leaves the auth Service.
export interface UserRecord {
  id: string;
  name: string;
  role: UserRole;
  passwordHash: string;
}

export type UserDocument = HydratedDocument<UserRecord>;

export const userSchema = new Schema<UserRecord>(
  {
    id: { type: String, required: true, unique: true, cast: false, validate: isIdentifier },
    name: { type: String, required: true, maxlength: 100, match: /\S/, cast: false },
    role: { type: String, required: true, enum: ['STUDENT', 'ADMIN'], cast: false },
    passwordHash: { type: String, required: true, cast: false },
  },
  { strict: 'throw', id: false, versionKey: false },
);

export const UserModel = model<UserRecord>('User', userSchema);
