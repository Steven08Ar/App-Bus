import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users.schema';

export const PRIVACY_REQUEST_TYPES = ['EXPORT', 'DELETE'] as const;
export type PrivacyRequestType = (typeof PRIVACY_REQUEST_TYPES)[number];

export const PRIVACY_REQUEST_STATUSES = [
  'PENDIENTE',
  'COMPLETADA',
  'RECHAZADA',
] as const;
export type PrivacyRequestStatus = (typeof PRIVACY_REQUEST_STATUSES)[number];

/**
 * Evidencia de las solicitudes de exportación y supresión de datos.
 * Tras una supresión, user_id queda en NULL y solo se conserva
 * subject_ref_hash (HMAC del correo previo), nunca el correo en claro.
 */
export const privacyRequests = pgTable(
  'privacy_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    subjectRefHash: varchar('subject_ref_hash', { length: 64 }).notNull(),
    requestType: varchar('request_type', { length: 16 })
      .$type<PrivacyRequestType>()
      .notNull(),
    status: varchar('status', { length: 16 })
      .$type<PrivacyRequestStatus>()
      .default('COMPLETADA')
      .notNull(),
    reason: varchar('reason', { length: 300 }),
    requestedAt: timestamp('requested_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    summary: text('summary'),
  },
  (table) => [
    check(
      'privacy_requests_type_chk',
      sql`${table.requestType} IN ('EXPORT', 'DELETE')`,
    ),
    check(
      'privacy_requests_status_chk',
      sql`${table.status} IN ('PENDIENTE', 'COMPLETADA', 'RECHAZADA')`,
    ),
    // El motivo en texto libre no se conserva una vez completada la solicitud.
    check(
      'privacy_requests_reason_redacted_chk',
      sql`${table.status} <> 'COMPLETADA' OR ${table.reason} IS NULL`,
    ),
    index('privacy_requests_completed_at_idx').on(table.completedAt),
    index('privacy_requests_user_idx').on(table.userId),
  ],
);

export type PrivacyRequestRecord = typeof privacyRequests.$inferSelect;
