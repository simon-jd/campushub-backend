import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { Types } from 'mongoose';
import { ReservationModel } from '../models/Reservation.model';
import { ResourceModel } from '../models/Resource.model';
import { UserModel } from '../models/User.model';

test('Mongoose schemas validate without a database', async (context: TestContext): Promise<void> => {
  await context.test(
    'User requires a valid ID, a non-blank name, a role and a password hash',
    async (): Promise<void> => {
      // Lab 10 added role and passwordHash as required stored fields.
      const valid = {
        id: 'user-456',
        name: 'Example Student',
        role: 'STUDENT',
        passwordHash: 'scrypt:00:00',
      };
      await assert.doesNotReject(new UserModel(valid).validate());
      await assert.doesNotReject(new UserModel({ ...valid, role: 'ADMIN' }).validate());
      for (const data of [
        {},
        { ...valid, id: ' ' },
        { ...valid, name: ' ' },
        { ...valid, name: 12 },
        { id: valid.id, name: valid.name, passwordHash: valid.passwordHash },
        { ...valid, role: 'student' },
        { ...valid, role: 'SUPERUSER' },
        { id: valid.id, name: valid.name, role: valid.role },
        { ...valid, passwordHash: 42 },
      ]) {
        await assert.rejects(new UserModel(data).validate());
      }
      // A plain password is not a stored path, so it can never be persisted by mistake.
      assert.throws((): unknown => new UserModel({ ...valid, password: 'hunter2hunter2' }));
    },
  );

  await context.test(
    'Resource requires the domain enum, location and a boolean',
    async (): Promise<void> => {
      const valid = {
        name: 'Study Room',
        type: 'ROOM',
        location: 'Library',
        isAvailable: true,
      };
      await assert.doesNotReject(new ResourceModel(valid).validate());
      for (const changes of [
        { type: 'STUDY_ROOM' },
        { location: '' },
        { isAvailable: 'true' },
        { name: ' '.repeat(2) },
      ]) {
        await assert.rejects(new ResourceModel({ ...valid, ...changes }).validate());
      }
      // MongoDB's _id is the identity; an API-style id field is not a stored path.
      assert.throws((): unknown => new ResourceModel({ ...valid, id: 'res-101' }));
      assert.throws((): unknown => new ResourceModel({ ...valid, unexpected: true }));
    },
  );

  await context.test(
    'Reservation references Resource by ObjectId and enforces status and ordering',
    async (): Promise<void> => {
      const resourceId = ReservationModel.schema.path('resourceId');
      assert.equal(resourceId.instance, 'ObjectId');
      assert.equal(resourceId.options.ref, 'Resource');

      const valid = {
        resourceId: new Types.ObjectId(),
        userId: 'user-456',
        startTime: new Date('2099-10-01T10:00:00Z'),
        endTime: new Date('2099-10-01T11:00:00Z'),
        status: 'CONFIRMED',
      };
      for (const status of ['PENDING', 'CONFIRMED', 'CANCELLED']) {
        await assert.doesNotReject(new ReservationModel({ ...valid, status }).validate());
      }
      for (const changes of [
        { resourceId: 'res-101' },
        { userId: '' },
        { userId: 42 },
        { status: 'DONE' },
        { startTime: 'not-a-date' },
        { endTime: new Date('2099-10-01T10:00:00Z') },
        { endTime: new Date('2099-10-01T09:00:00Z') },
      ]) {
        await assert.rejects(new ReservationModel({ ...valid, ...changes }).validate());
      }
      await assert.rejects(new ReservationModel({}).validate());
      assert.throws((): unknown => new ReservationModel({ ...valid, unexpected: true }));
    },
  );
}).catch((error: unknown): void => {
  console.error(error);
  process.exitCode = 1;
});
