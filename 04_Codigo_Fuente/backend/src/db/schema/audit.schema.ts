import { sql } from 'drizzle-orm';
import {
  check,
  index,
  jsonb,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users.schema';

export const securityAuditLogs = pgTable(
  'security_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorRole: varchar('actor_role', { length: 16 }),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    targetType: varchar('target_type', { length: 32 }),
    targetId: varchar('target_id', { length: 64 }),
    outcome: varchar('outcome', { length: 16 }).notNull(),
    ipHash: varchar('ip_hash', { length: 64 }),
    metadataJson: jsonb('metadata_json')
      .$type<Record<string, unknown>>()
      .default(sql`'{}'::jsonb`)
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      'security_audit_logs_outcome_check',
      sql`${table.outcome} IN ('SUCCESS', 'FAILURE', 'BLOCKED')`,
    ),
    index('security_audit_logs_created_idx').on(table.createdAt),
    index('security_audit_logs_event_idx').on(table.eventType, table.createdAt),
  ],
);

export type SecurityAuditLogRecord = typeof securityAuditLogs.$inferSelect;
export type NewSecurityAuditLogRecord = typeof securityAuditLogs.$inferInsert;
