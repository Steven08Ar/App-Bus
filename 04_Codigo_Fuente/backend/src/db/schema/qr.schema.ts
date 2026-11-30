import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

export const QR_KEY_STATUSES = ['ACTIVE', 'VERIFY_ONLY', 'REVOKED'] as const;
export type QrKeyStatus = (typeof QR_KEY_STATUSES)[number];

/**
 * Claves Ed25519 que firman los códigos QR dinámicos (formato ab1).
 * Solo la clave ACTIVE conserva su material privado (cifrado con AES-256-GCM);
 * al pasar a VERIFY_ONLY o REVOKED se borra a NULL, y la base lo impone con un CHECK.
 */
export const qrSigningKeys = pgTable(
  'qr_signing_keys',
  {
    kid: varchar('kid', { length: 32 }).primaryKey(),
    algorithm: varchar('algorithm', { length: 16 })
      .default('Ed25519')
      .notNull(),
    publicKeyPem: text('public_key_pem').notNull(),
    publicKeyRawB64Url: varchar('public_key_raw_b64url', {
      length: 64,
    }).notNull(),
    privateKeyEncrypted: text('private_key_encrypted'),
    status: varchar('status', { length: 16 })
      .$type<QrKeyStatus>()
      .default('ACTIVE')
      .notNull(),
    activatedAt: timestamp('activated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    verifyUntil: timestamp('verify_until', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check('qr_signing_keys_algorithm_chk', sql`${table.algorithm} = 'Ed25519'`),
    check(
      'qr_signing_keys_status_chk',
      sql`${table.status} IN ('ACTIVE', 'VERIFY_ONLY', 'REVOKED')`,
    ),
    check(
      'qr_signing_keys_private_only_active_chk',
      sql`(${table.status} = 'ACTIVE' AND ${table.privateKeyEncrypted} IS NOT NULL) OR (${table.status} IN ('VERIFY_ONLY', 'REVOKED') AND ${table.privateKeyEncrypted} IS NULL)`,
    ),
    uniqueIndex('qr_signing_keys_single_active_uidx')
      .on(sql`(1)`)
      .where(sql`${table.status} = 'ACTIVE'`),
    index('qr_signing_keys_status_idx').on(table.status),
  ],
);

export type QrSigningKeyRecord = typeof qrSigningKeys.$inferSelect;
