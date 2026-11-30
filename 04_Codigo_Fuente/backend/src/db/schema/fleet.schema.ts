import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  doublePrecision,
  geometry,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  boolean,
} from 'drizzle-orm/pg-core';
import { users } from './users.schema';

const lineString = customType<{ data: string }>({
  dataType: () => 'geometry(LineString, 4326)',
});
const timestamps = () => ({
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const buses = pgTable(
  'buses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 32 }).notNull(),
    plate: varchar('plate', { length: 20 }).notNull(),
    capacity: integer('capacity').default(40).notNull(),
    assignedOperatorUserId: uuid('assigned_operator_user_id').references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    isActive: boolean('is_active').default(true).notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('buses_code_uidx').on(t.code),
    uniqueIndex('buses_plate_uidx').on(t.plate),
    index('buses_operator_idx').on(t.assignedOperatorUserId),
    check(
      'buses_capacity_check',
      sql`${t.capacity} > 0 AND ${t.capacity} <= 200`,
    ),
  ],
);

export const routes = pgTable(
  'routes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 32 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    colorHex: varchar('color_hex', { length: 7 }).default('#0F766E').notNull(),
    pathGeom: lineString('path_geom').notNull(),
    lengthMeters: doublePrecision('length_meters').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('routes_code_uidx').on(t.code),
    index('routes_path_gist_idx').using('gist', t.pathGeom),
    index('routes_active_idx').on(t.isActive),
    check(
      'routes_geometry_check',
      sql`ST_IsValid(${t.pathGeom}) AND ST_NPoints(${t.pathGeom}) >= 2 AND ${t.lengthMeters} >= 10`,
    ),
    check('routes_color_check', sql`${t.colorHex} ~ '^#[0-9A-Fa-f]{6}$'`),
  ],
);

export const stops = pgTable(
  'stops',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 32 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    addressHint: varchar('address_hint', { length: 180 }),
    locationGeom: geometry('location_geom', {
      type: 'point',
      mode: 'xy',
      srid: 4326,
    }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('stops_code_uidx').on(t.code),
    index('stops_location_gist_idx').using('gist', t.locationGeom),
    index('stops_geography_gist_idx').using(
      'gist',
      sql`(${t.locationGeom}::geography)`,
    ),
    index('stops_active_idx').on(t.isActive),
  ],
);

export const routeStops = pgTable(
  'route_stops',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    routeId: uuid('route_id')
      .notNull()
      .references(() => routes.id, { onDelete: 'cascade' }),
    stopId: uuid('stop_id')
      .notNull()
      .references(() => stops.id, { onDelete: 'restrict' }),
    sequence: integer('sequence').notNull(),
    lineFraction: doublePrecision('line_fraction').notNull(),
    distanceFromStartMeters: doublePrecision('distance_from_start_m').notNull(),
    estimatedOffsetSeconds: integer('estimated_offset_sec')
      .default(0)
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex('route_stops_route_seq_uidx').on(t.routeId, t.sequence),
    index('route_stops_route_stop_seq_idx').on(t.routeId, t.stopId, t.sequence),
    index('route_stops_stop_idx').on(t.stopId),
    check('route_stops_sequence_check', sql`${t.sequence} >= 1`),
    check('route_stops_fraction_check', sql`${t.lineFraction} BETWEEN 0 AND 1`),
    check('route_stops_offset_check', sql`${t.estimatedOffsetSeconds} >= 0`),
  ],
);
