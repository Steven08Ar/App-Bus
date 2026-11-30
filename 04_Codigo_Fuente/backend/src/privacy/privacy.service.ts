import * as crypto from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, count, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { SecurityAuditService } from '../audit/security-audit.service';
import {
  generateOpaqueToken,
  hashPassword,
  verifyPassword,
} from '../auth/password.util';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import {
  privacyRequests,
  PrivacyRequestStatus,
  PrivacyRequestType,
  refreshTokens,
  securityAuditLogs,
  userConsents,
  users,
} from '../db/schema';
import { PrivacyRegistry } from '../privacy-registry/privacy-registry.service';
import { WsSessionRegistry } from '../ws/ws-session.registry';

/** Claves del paquete de exportación que los contribuyentes no pueden sobrescribir. */
const RESERVED_EXPORT_KEYS = new Set([
  'exportedAt',
  'account',
  'consents',
  'activeSessionsCount',
  'privacyRequests',
]);

export interface PrivacyExportResult {
  exportedAt: string;
  account: {
    id: string;
    name: string;
    email: string;
    role: string;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  };
  consents: Array<{
    id: string;
    consentType: string;
    version: string;
    acceptedAt: Date;
    revokedAt: Date | null;
  }>;
  activeSessionsCount: number;
  privacyRequests: Array<{
    id: string;
    requestType: PrivacyRequestType;
    status: PrivacyRequestStatus;
    requestedAt: Date;
    completedAt: Date | null;
    summary: string | null;
  }>;
  [section: string]: unknown;
}

export interface PrivacyDeleteResult {
  requestId: string;
  status: 'COMPLETADA';
  completedAt: string;
}

export interface ListPrivacyRequestsQuery {
  page: number;
  limit: number;
  requestType?: PrivacyRequestType;
  status?: PrivacyRequestStatus;
}

export interface Actor {
  userId: string;
  role: string;
  ip?: string;
}

@Injectable()
export class PrivacyService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly configService: ConfigService,
    private readonly registry: PrivacyRegistry,
    private readonly auditService: SecurityAuditService,
    private readonly wsSessionRegistry: WsSessionRegistry,
  ) {}

  /**
   * HMAC-SHA256 estable del correo: permite saber que un titular ejerció sus
   * derechos sin guardar su correo en claro.
   */
  subjectRefHash(email: string): string {
    return crypto
      .createHmac(
        'sha256',
        this.configService.getOrThrow<string>('PRIVACY_HMAC_SECRET'),
      )
      .update(email.trim().toLowerCase())
      .digest('hex');
  }

  async exportUserData(actor: Actor): Promise<PrivacyExportResult> {
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, actor.userId))
      .limit(1);
    if (!user) {
      throw new UnauthorizedException('Usuario no autorizado');
    }
    if (!user.isActive) {
      throw new ForbiddenException('La cuenta de usuario está inactiva');
    }

    const now = new Date();
    // La propia exportación queda como evidencia y aparece en el paquete.
    await this.db.insert(privacyRequests).values({
      userId: user.id,
      subjectRefHash: this.subjectRefHash(user.email),
      requestType: 'EXPORT',
      status: 'COMPLETADA',
      requestedAt: now,
      completedAt: now,
      summary: 'Exportación completada',
    });

    const [consents, [sessions], requests] = await Promise.all([
      this.db
        .select({
          id: userConsents.id,
          consentType: userConsents.consentType,
          version: userConsents.version,
          acceptedAt: userConsents.acceptedAt,
          revokedAt: userConsents.revokedAt,
        })
        .from(userConsents)
        .where(eq(userConsents.userId, user.id))
        .orderBy(desc(userConsents.acceptedAt)),
      this.db
        .select({ n: count() })
        .from(refreshTokens)
        .where(
          and(
            eq(refreshTokens.userId, user.id),
            isNull(refreshTokens.revokedAt),
            gt(refreshTokens.expiresAt, now),
          ),
        ),
      this.db
        .select({
          id: privacyRequests.id,
          requestType: privacyRequests.requestType,
          status: privacyRequests.status,
          requestedAt: privacyRequests.requestedAt,
          completedAt: privacyRequests.completedAt,
          summary: privacyRequests.summary,
        })
        .from(privacyRequests)
        .where(eq(privacyRequests.userId, user.id))
        .orderBy(desc(privacyRequests.requestedAt)),
    ]);

    const result: PrivacyExportResult = {
      exportedAt: now.toISOString(),
      account: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      consents,
      activeSessionsCount: Number(sessions?.n ?? 0),
      privacyRequests: requests,
    };

    for (const contributor of this.registry.list()) {
      const data = await contributor.exportUserData(user.id);
      mergeExportSection(result, contributor.key, data);
    }

    await this.auditService.record({
      actorUserId: user.id,
      actorRole: user.role,
      eventType: 'PRIVACY_EXPORTED',
      targetType: 'user',
      targetId: user.id,
      outcome: 'SUCCESS',
      ip: actor.ip,
    });

    return result;
  }

  async deleteAccount(
    actor: Actor,
    currentPassword: string,
  ): Promise<PrivacyDeleteResult> {
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, actor.userId))
      .limit(1);
    if (!user) {
      throw new UnauthorizedException('Usuario no autorizado');
    }
    if (!(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new UnauthorizedException('La contraseña actual es incorrecta');
    }

    const now = new Date();
    const subjectRefHash = this.subjectRefHash(user.email);
    // Contraseña aleatoria que nadie conoce: la cuenta no vuelve a poder iniciar sesión.
    const unusablePasswordHash = await hashPassword(generateOpaqueToken());

    const requestId = await this.db.transaction(async (tx) => {
      // Se bloquea la fila del titular para que nadie la modifique a la vez.
      const [locked] = await tx
        .select({ id: users.id, role: users.role, isActive: users.isActive })
        .from(users)
        .where(eq(users.id, user.id))
        .limit(1)
        .for('update');
      if (!locked) {
        throw new UnauthorizedException('Usuario no autorizado');
      }

      if (locked.role === 'ADMIN' && locked.isActive) {
        // Bloquea todas las filas de administradores activos antes de contarlos,
        // para que dos supresiones simultáneas no dejen el sistema sin ninguno.
        const activeAdmins = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)))
          .for('update');
        if (activeAdmins.length <= 1) {
          throw new ConflictException(
            'No se puede eliminar al último administrador activo',
          );
        }
      }

      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshTokens.userId, user.id),
            isNull(refreshTokens.revokedAt),
          ),
        );
      await tx
        .update(userConsents)
        .set({ revokedAt: now })
        .where(
          and(eq(userConsents.userId, user.id), isNull(userConsents.revokedAt)),
        );
      await tx
        .update(privacyRequests)
        .set({ userId: null })
        .where(eq(privacyRequests.userId, user.id));
      // Quién actuó y sobre quién: ambos se desvinculan de la persona suprimida.
      await tx
        .update(securityAuditLogs)
        .set({ actorUserId: null })
        .where(eq(securityAuditLogs.actorUserId, user.id));
      await tx
        .update(securityAuditLogs)
        .set({ targetId: null })
        .where(
          and(
            eq(securityAuditLogs.targetType, 'user'),
            eq(securityAuditLogs.targetId, user.id),
          ),
        );

      // Abordajes, viajes, buses asignados… Si alguno no puede anonimizarse
      // (por ejemplo, un viaje en curso), lanza un error y se revierte todo.
      for (const contributor of this.registry.list()) {
        await contributor.anonymizeUser(user.id, tx);
      }

      await tx
        .update(users)
        .set({
          name: 'Cuenta eliminada',
          email: sql`'deleted+' || ${users.id}::text || '@redacted.invalid'`,
          passwordHash: unusablePasswordHash,
          isActive: false,
          updatedAt: now,
        })
        .where(eq(users.id, user.id));

      const [request] = await tx
        .insert(privacyRequests)
        .values({
          userId: null,
          subjectRefHash,
          requestType: 'DELETE',
          status: 'COMPLETADA',
          reason: null,
          requestedAt: now,
          completedAt: now,
          summary: 'Cuenta anonimizada y referencias desvinculadas',
        })
        .returning({ id: privacyRequests.id });
      if (!request) {
        throw new Error('No se pudo registrar la solicitud de supresión');
      }
      return request.id;
    });

    this.wsSessionRegistry.disconnectUser(user.id, 'Cuenta eliminada');

    await this.auditService.record({
      actorUserId: null,
      actorRole: null,
      eventType: 'PRIVACY_DELETED',
      targetType: 'privacy_request',
      targetId: requestId,
      outcome: 'SUCCESS',
      ip: actor.ip,
    });

    return {
      requestId,
      status: 'COMPLETADA',
      completedAt: now.toISOString(),
    };
  }

  async listRequests(query: ListPrivacyRequestsQuery, actor: Actor) {
    const conditions = [
      query.requestType
        ? eq(privacyRequests.requestType, query.requestType)
        : undefined,
      query.status ? eq(privacyRequests.status, query.status) : undefined,
    ].filter((c) => c !== undefined);
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [[total], items] = await Promise.all([
      this.db.select({ n: count() }).from(privacyRequests).where(where),
      this.db
        .select({
          id: privacyRequests.id,
          userId: privacyRequests.userId,
          subjectRefHash: privacyRequests.subjectRefHash,
          requestType: privacyRequests.requestType,
          status: privacyRequests.status,
          requestedAt: privacyRequests.requestedAt,
          completedAt: privacyRequests.completedAt,
          summary: privacyRequests.summary,
        })
        .from(privacyRequests)
        .where(where)
        .orderBy(desc(privacyRequests.requestedAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit),
    ]);

    await this.auditService.record({
      actorUserId: actor.userId,
      actorRole: actor.role,
      eventType: 'ADMIN_PRIVACY_READ',
      targetType: 'privacy_request',
      outcome: 'SUCCESS',
      ip: actor.ip,
      metadata: { page: query.page, limit: query.limit },
    });

    return {
      items,
      total: Number(total?.n ?? 0),
      page: query.page,
      limit: query.limit,
    };
  }
}

/**
 * Incorpora la sección de un contribuyente al paquete de exportación:
 * - un objeto se reparte en el nivel superior (p. ej. { assignedBuses, operatedTrips });
 * - una lista u otro valor va bajo la clave del contribuyente (p. ej. boardings);
 * - nunca se sobrescriben las claves propias del paquete ni las de otro contribuyente.
 */
export function mergeExportSection(
  result: Record<string, unknown>,
  key: string,
  data: unknown,
): void {
  if (data === undefined || data === null) {
    return;
  }
  if (typeof data === 'object' && !Array.isArray(data)) {
    for (const [field, value] of Object.entries(data)) {
      const target =
        RESERVED_EXPORT_KEYS.has(field) || field in result
          ? `${key}.${field}`
          : field;
      result[target] = value;
    }
    return;
  }
  const target =
    RESERVED_EXPORT_KEYS.has(key) || key in result ? `${key}.data` : key;
  result[target] = data;
}
