import { connectDatabase, disconnectDatabase } from '../app';
import { loadSeedAuthConfig } from '../config/auth';
import { loadConfig } from '../config/environment';
import type { SeedUser } from '../interfaces/auth.interface';
import { seedUsers } from '../services/auth.service';
import { seedReservations } from '../services/reservation.service';
import { seedResources } from '../services/resource.service';
import type { Reservation, Resource } from '../types/reservation';

// Fixed ObjectIds mirror Lab 2's res-101 to res-104, so manual curl requests stay copyable.
const sampleResources: readonly Resource[] = [
  {
    id: '000000000000000000000101',
    name: 'Study Room 302',
    type: 'ROOM',
    location: 'Library, Floor 3',
    isAvailable: true,
  },
  {
    id: '000000000000000000000102',
    name: '3D Printer A',
    type: 'EQUIPMENT',
    location: 'Makerspace',
    isAvailable: true,
  },
  {
    id: '000000000000000000000103',
    name: 'Computer Lab 201',
    type: 'LAB',
    location: 'Science Building, Floor 2',
    isAvailable: true,
  },
  {
    id: '000000000000000000000104',
    name: 'Study Room 304',
    type: 'ROOM',
    location: 'Library, Floor 3',
    isAvailable: false,
  },
];

// One PENDING booking so PATCH /reservations/{id}/confirm has something to act on during
// manual checks. It sits on the lab resource at a far-future hour to stay clear of ad-hoc
// bookings, and reseeding returns it to PENDING so the transition can be retried.
const sampleReservations: readonly Reservation[] = [
  {
    id: '000000000000000000000201',
    resourceId: '000000000000000000000103',
    userId: 'user-456',
    startTime: '2099-12-31T09:00:00.000Z',
    endTime: '2099-12-31T10:00:00.000Z',
    status: 'PENDING',
  },
];

// Demo accounts for the Lab 10 login flow. They share DEMO_USER_PASSWORD from the local .env, so
// no credential is committed. user-456 owns the PENDING sample reservation below.
function demoUsers(password: string): SeedUser[] {
  return [
    { id: 'user-456', name: 'Demo Student', role: 'STUDENT', password },
    { id: 'student-a', name: 'Student A', role: 'STUDENT', password },
    { id: 'student-b', name: 'Student B', role: 'STUDENT', password },
    { id: 'admin', name: 'CampusHub Admin', role: 'ADMIN', password },
  ];
}

async function seed(): Promise<void> {
  const config = loadConfig(process.env);
  const { demoUserPassword } = loadSeedAuthConfig(process.env);
  try {
    await connectDatabase(config.database);
    const users = await seedUsers(demoUsers(demoUserPassword));
    console.log(`Seeded ${users.length} demo users into ${config.database.dbName}:`);
    console.table(users);
    const resources = await seedResources(sampleResources);
    console.log(`Seeded ${resources.length} resources into ${config.database.dbName}:`);
    console.table(resources);
    const reservations = await seedReservations(sampleReservations);
    console.log(`Seeded ${reservations.length} reservations into ${config.database.dbName}:`);
    console.table(reservations);
  } finally {
    await disconnectDatabase();
  }
}

seed().catch((error: unknown): void => {
  console.error(
    'Unable to seed CampusHub resources:',
    error instanceof Error ? error.message : 'Unknown error',
  );
  process.exitCode = 1;
});
