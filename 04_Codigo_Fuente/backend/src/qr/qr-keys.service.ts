import * as crypto from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import { SecurityAuditService } from '../audit/security-audit.service';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { QrSigningKeyRecord, qrSigningKeys } from '../db/schema';
import {
  decryptPrivateKey,
  encryptPrivateKey,
  generateKid,
  generateQrKeyPair,
  publicKeyFromPem,
  QrVerificationKey,
  QrVerifier,
} from './qr-crypto';

const MS_PER_HOUR = 60 * 60 * 1000;

export interface QrActor {
  userId: string;
  role: string;
  ip?: string;
}

export interface RotateQrKeyOptions {
  graceHours: number;
  emergencyRevokePrevious: boolean;
}

export interface ActiveSigningKey {
  kid: string;
  privateKey: crypto.KeyObject;
}

@Injectable()
export class QrKeysService implements OnModuleInit {
  private readonly logger = new Logger(QrKeysService.name);
  private cachedSigningKey: ActiveSigningKey | undefined;

  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly configService: ConfigService,
    private readonly auditService: SecurityAuditService,
  ) {}

  /** Crea la primera clave al arrancar si el QR está activo y no hay ninguna ACTIVE. */
  async onModuleInit(): Promise<void> {
    if (!this.isFeatureEnabled()) {
      return;
    }
    if (!this.getSecret()) {
      this.logger.warn(
        'QR_KEY_ENCRYPTION_SECRET no está definido: los endpoints del QR responderán 503',
      );
      return;
    }
    try {
      await this.ensureActiveKey();
    } catch (error) {
      // No impide el arranque (por ejemplo, migraciones aún sin aplicar).
      this.logger.warn(
        `No se pudo preparar la clave QR activa: ${(error as Error).message}`,
      );
    }
  }

  isFeatureEnabled(): boolean {
    return (
      this.configService.get<boolean>('FEATURE_QR_BOARDING_ENABLED') !== false
    );
  }

  assertFeatureEnabled(): void {
    if (!this.isFeatureEnabled()) {
      throw new ServiceUnavailableException(
        'El registro de abordaje por QR está deshabilitado',
      );
    }
  }

  /** Devuelve la clave ACTIVE, creándola si no existe. */
  async ensureActiveKey(): Promise<QrSigningKeyRecord> {
    const existing = await this.findActiveKey();
    if (existing) {
      return existing;
    }
    try {
      const created = await this.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(qrSigningKeys)
          .values(this.buildNewKeyRow(new Date()))
          .returning();
        return inserted;
      });
      if (created) {
        await this.auditService.record({
          eventType: 'QR_KEY_CREATED',
          targetType: 'qr_key',
          targetId: created.kid,
          outcome: 'SUCCESS',
        });
        return created;
      }
    } catch (error) {
      // Otra instancia la creó a la vez (índice único de una sola ACTIVE).
      const raced = await this.findActiveKey();
      if (raced) {
        return raced;
      }
      throw error;
    }
    throw new Error('No se pudo crear la clave QR activa');
  }

  /** Clave privada ACTIVE descifrada (en memoria, nunca en respuestas ni registros). */
  async getActiveSigningKey(): Promise<ActiveSigningKey> {
    const secret = this.requireSecret();
    const active = await this.findActiveKey();
    if (!active || !active.privateKeyEncrypted) {
      throw new ServiceUnavailableException('No hay una clave QR activa');
    }
    if (this.cachedSigningKey?.kid === active.kid) {
      return this.cachedSigningKey;
    }
    const privateKey = decryptPrivateKey(
      active.privateKeyEncrypted,
      secret,
      active.kid,
    );
    this.cachedSigningKey = { kid: active.kid, privateKey };
    return this.cachedSigningKey;
  }

  /**
   * Rota la clave: la anterior pasa a VERIFY_ONLY durante graceHours (o a
   * REVOKED de inmediato) y pierde su material privado; la nueva queda ACTIVE.
   */
  async rotate(
    options: RotateQrKeyOptions,
    actor: QrActor,
  ): Promise<QrSigningKeyRecord> {
    const secret = this.requireSecret();
    const now = new Date();

    const { created, previous } = await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(qrSigningKeys)
        .where(eq(qrSigningKeys.status, 'ACTIVE'))
        .limit(1)
        .for('update');

      if (current) {
        await tx
          .update(qrSigningKeys)
          .set(
            options.emergencyRevokePrevious
              ? {
                  status: 'REVOKED',
                  privateKeyEncrypted: null,
                  revokedAt: now,
                  verifyUntil: null,
                }
              : {
                  status: 'VERIFY_ONLY',
                  privateKeyEncrypted: null,
                  verifyUntil: new Date(
                    now.getTime() + options.graceHours * MS_PER_HOUR,
                  ),
                },
          )
          .where(eq(qrSigningKeys.kid, current.kid));
      }

      const [inserted] = await tx
        .insert(qrSigningKeys)
        .values(this.buildNewKeyRow(now, secret))
        .returning();
      if (!inserted) {
        throw new Error('No se pudo crear la nueva clave QR');
      }
      return { created: inserted, previous: current };
    });

    this.cachedSigningKey = undefined;

    await this.auditService.record({
      actorUserId: actor.userId,
      actorRole: actor.role,
      eventType: 'QR_KEY_ROTATED',
      targetType: 'qr_key',
      targetId: created.kid,
      outcome: 'SUCCESS',
      ip: actor.ip,
      metadata: {
        previousKid: previous?.kid ?? null,
        previousStatus: previous
          ? options.emergencyRevokePrevious
            ? 'REVOKED'
            : 'VERIFY_ONLY'
          : null,
        graceHours: options.emergencyRevokePrevious ? 0 : options.graceHours,
      },
    });

    return created;
  }

  /** Metadatos de todas las claves, sin material privado. */
  async listKeys(): Promise<QrSigningKeyRecord[]> {
    return this.db
      .select()
      .from(qrSigningKeys)
      .orderBy(desc(qrSigningKeys.activatedAt));
  }

  /** Claves que la app del Bus puede usar para verificar: ACTIVE y VERIFY_ONLY vigentes. */
  async listVerificationKeys(now = new Date()): Promise<QrSigningKeyRecord[]> {
    return this.db
      .select()
      .from(qrSigningKeys)
      .where(
        or(
          eq(qrSigningKeys.status, 'ACTIVE'),
          and(
            eq(qrSigningKeys.status, 'VERIFY_ONLY'),
            gt(qrSigningKeys.verifyUntil, now),
          ),
        ),
      )
      .orderBy(desc(qrSigningKeys.activatedAt));
  }

  /**
   * Verificador con todas las claves conocidas (incluidas las revocadas, para
   * distinguir "clave revocada" de "clave desconocida"). Lo usará el módulo de
   * abordajes al sincronizar escaneos.
   */
  async createVerifier(): Promise<QrVerifier> {
    const rows = await this.db
      .select()
      .from(qrSigningKeys)
      .where(
        inArray(qrSigningKeys.status, ['ACTIVE', 'VERIFY_ONLY', 'REVOKED']),
      );
    const keys = new Map<string, QrVerificationKey>(
      rows.map((row) => [
        row.kid,
        {
          kid: row.kid,
          publicKey: publicKeyFromPem(row.publicKeyPem),
          status: row.status,
          verifyUntil: row.verifyUntil,
        },
      ]),
    );
    return new QrVerifier((kid) => keys.get(kid), {
      clockSkewSeconds: this.getClockSkewSeconds(),
    });
  }

  getClockSkewSeconds(): number {
    return this.configService.get<number>('QR_CLOCK_SKEW_SECONDS') ?? 15;
  }

  getOfflineMaxSyncHours(): number {
    return this.configService.get<number>('QR_OFFLINE_MAX_SYNC_HOURS') ?? 72;
  }

  private async findActiveKey(): Promise<QrSigningKeyRecord | undefined> {
    const [active] = await this.db
      .select()
      .from(qrSigningKeys)
      .where(
        and(
          eq(qrSigningKeys.status, 'ACTIVE'),
          isNull(qrSigningKeys.revokedAt),
        ),
      )
      .limit(1);
    return active;
  }

  private buildNewKeyRow(
    now: Date,
    secret: string = this.requireSecret(),
  ): typeof qrSigningKeys.$inferInsert {
    const kid = generateKid(now);
    const pair = generateQrKeyPair();
    return {
      kid,
      algorithm: 'Ed25519',
      publicKeyPem: pair.publicKeyPem,
      publicKeyRawB64Url: pair.publicKeyRawB64Url,
      privateKeyEncrypted: encryptPrivateKey(
        pair.privateKeyPkcs8Der,
        secret,
        kid,
      ),
      status: 'ACTIVE',
      activatedAt: now,
    };
  }

  private getSecret(): string | undefined {
    const secret = this.configService.get<string>('QR_KEY_ENCRYPTION_SECRET');
    return secret && secret.length >= 32 ? secret : undefined;
  }

  private requireSecret(): string {
    const secret = this.getSecret();
    if (!secret) {
      throw new ServiceUnavailableException(
        'El módulo QR no tiene configurada su clave de cifrado',
      );
    }
    return secret;
  }
}
