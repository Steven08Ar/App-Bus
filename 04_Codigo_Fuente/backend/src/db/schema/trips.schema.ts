import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  geometry,
  index,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { buses, routes } from './fleet.schema';
import { users } from './users.schema';

export const tripStatuses = ['EN_CURSO', 'FINALIZADO', 'CANCELADO'] as const;
export type TripStatus = (typeof tripStatuses)[number];
export type EndStatus = Exclude<TripStatus, 'EN_CURSO'>;
export const positionSources = ['PHONE', 'GPS_DEVICE'] as const;
export type PositionSource = (typeof positionSources)[number];

const point = (name: string) =>
  geometry(name, { type: 'point', mode: 'xy', srid: 4326 });
const time = (name: string) => timestamp(name, { withTimezone: true });

export const trips = pgTable(
  'trips',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    busId: uuid('bus_id')
      .notNull()
      .references(() => buses.id, { onDelete: 'restrict' }),
    routeId: uuid('route_id')
      .notNull()
      .references(() => routes.id, { onDelete: 'restrict' }),
    operatorUserId: uuid('operator_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    status: varchar('status', { length: 16 })
      .$type<TripStatus>()
      .default('EN_CURSO')
      .notNull(),
    startedAt: time('started_at').defaultNow().notNull(),
    endedAt: time('ended_at'),
    lastPositionGeom: point('last_position_geom'),
    lastSnappedGeom: point('last_snapped_geom'),
    lastRouteFraction: doublePrecision('last_route_fraction'),
    lastSpeedMps: doublePrecision('last_speed_mps'),
    lastHeadingDeg: doublePrecision('last_heading_deg'),
    lastPositionAt: time('last_position_at'),
    lastOffRoute: boolean('last_off_route'),
    createdAt: time('created_at').defaultNow().notNull(),
    updatedAt: time('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('trips_active_bus_uidx')
      .on(t.busId)
      .where(sql`${t.status} = 'EN_CURSO'`),
    uniqueIndex('trips_active_operator_uidx')
      .on(t.operatorUserId)
      .where(sql`${t.status} = 'EN_CURSO' AND ${t.operatorUserId} IS NOT NULL`),
    index('trips_route_status_idx').on(t.routeId, t.status),
    index('trips_started_at_idx').on(t.startedAt.desc()),
    check(
      'trips_status_check',
      sql`${t.status} IN ('EN_CURSO', 'FINALIZADO', 'CANCELADO')`,
    ),
    check(
      'trips_end_check',
      sql`(${t.status} = 'EN_CURSO') = (${t.endedAt} IS NULL)`,
    ),
    check('trips_fraction_check', sql`${t.lastRouteFraction} BETWEEN 0 AND 1`),
  ],
);

export const busPositions = pgTable(
  'bus_positions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    busId: uuid('bus_id')
      .notNull()
      .references(() => buses.id, { onDelete: 'restrict' }),
    routeId: uuid('route_id')
      .notNull()
      .references(() => routes.id, { onDelete: 'restrict' }),
    clientPointId: uuid('client_point_id'),
    locationGeom: point('location_geom').notNull(),
    snappedGeom: point('snapped_geom').notNull(),
    routeFraction: doublePrecision('route_fraction').notNull(),
    offRoute: boolean('off_route').notNull(),
    speedMps: doublePrecision('speed_mps'),
    headingDeg: doublePrecision('heading_deg'),
    accuracyMeters: doublePrecision('accuracy_meters'),
    source: varchar('source', { length: 16 })
      .$type<PositionSource>()
      .default('PHONE')
      .notNull(),
    recordedAt: time('recorded_at').notNull(),
    receivedAt: time('received_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('bus_positions_trip_recorded_uidx').on(t.tripId, t.recordedAt),
    uniqueIndex('bus_positions_trip_client_point_uidx')
      .on(t.tripId, t.clientPointId)
      .where(sql`${t.clientPointId} IS NOT NULL`),
    index('bus_positions_location_gist_idx').using('gist', t.locationGeom),
    index('bus_positions_received_at_idx').on(t.receivedAt),
    check(
      'bus_positions_fraction_check',
      sql`${t.routeFraction} BETWEEN 0 AND 1`,
    ),
    check('bus_positions_speed_check', sql`${t.speedMps} BETWEEN 0 AND 40`),
    check(
      'bus_positions_heading_check',
      sql`${t.headingDeg} BETWEEN 0 AND 360`,
    ),
    check('bus_positions_accuracy_check', sql`${t.accuracyMeters} >= 0`),
    check(
      'bus_positions_source_check',
      sql`${t.source} IN ('PHONE', 'GPS_DEVICE')`,
    ),
  ],
);
