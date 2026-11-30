import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { buses, routes, stops } from './fleet.schema';
import { qrSigningKeys } from './qr.schema';
import { trips } from './trips.schema';
import { users } from './users.schema';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const boardings = pgTable(
  'boardings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientEventId: uuid('client_event_id').notNull(),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'restrict' }),
    busId: uuid('bus_id')
      .notNull()
      .references(() => buses.id, { onDelete: 'restrict' }),
    routeId: uuid('route_id')
      .notNull()
      .references(() => routes.id, { onDelete: 'restrict' }),
    passengerUserId: uuid('passenger_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    operatorUserId: uuid('operator_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    stopId: uuid('stop_id').references(() => stops.id, {
      onDelete: 'set null',
    }),
    qrJti: uuid('qr_jti').notNull(),
    qrKid: varchar('qr_kid', { length: 32 })
      .notNull()
      .references(() => qrSigningKeys.kid, { onDelete: 'restrict' }),
    wasOffline: boolean('was_offline').default(false).notNull(),
    scannedAt: time('scanned_at').notNull(),
    syncedAt: time('synced_at').defaultNow().notNull(),
    createdAt: time('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('boardings_client_event_uidx').on(t.clientEventId),
    uniqueIndex('boardings_qr_jti_uidx').on(t.qrJti),
    uniqueIndex('boardings_trip_passenger_uidx')
      .on(t.tripId, t.passengerUserId)
      .where(sql`${t.passengerUserId} IS NOT NULL`),
    index('boardings_passenger_scanned_idx').on(
      t.passengerUserId,
      t.scannedAt.desc(),
    ),
    index('boardings_trip_scanned_idx').on(t.tripId, t.scannedAt.desc()),
    index('boardings_scanned_at_idx').on(t.scannedAt),
  ],
);
