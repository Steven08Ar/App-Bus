import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { SecurityAuditService } from '../audit/security-audit.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { hashPassword } from '../auth/password.util';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { refreshTokens, users } from '../db/schema';
import { WsSessionRegistry } from '../ws/ws-session.registry';
import {
  AdminUserItemDto,
  CreateUserDto,
  ListUsersQueryDto,
  PaginatedAdminUsersDto,
  UpdateUserDto,
} from './dto/admin-users.dto';

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  if ((error as { code?: unknown }).code === '23505') {
    return true;
  }
  const cause = (error as { cause?: unknown }).cause;
  return (
    typeof cause === 'object' &&
    cause !== null &&
    (cause as { code?: unknown }).code === '23505'
  );
}

@Injectable()
export class AdminUsersService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly auditService: SecurityAuditService,
    private readonly wsSessionRegistry: WsSessionRegistry,
  ) {}

  async listUsers(query: ListUsersQueryDto): Promise<PaginatedAdminUsersDto> {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 20;
    const offset = (page - 1) * limit;

    const conditions = [];

    if (query.role) {
      conditions.push(eq(users.role, query.role));
    }

    if (query.isActive !== undefined) {
      conditions.push(eq(users.isActive, query.isActive));
    }

    if (query.q && query.q.trim().length > 0) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push(
        or(ilike(users.name, pattern), ilike(users.email, pattern)),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalResult] = await this.db
      .select({ count: count() })
      .from(users)
      .where(whereClause);

    const total = Number(totalResult?.count ?? 0);

    const rows = await this.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(whereClause)
      .orderBy(desc(users.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      items: rows,
      total,
      page,
      limit,
    };
  }

  async createUser(
    dto: CreateUserDto,
    actor: AuthenticatedUser,
    ip?: string,
  ): Promise<AdminUserItemDto> {
    const normalizedEmail = dto.email.trim().toLowerCase();

    const [existing] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing) {
      throw new ConflictException('El correo electrónico ya está registrado');
    }

    const passwordHash = await hashPassword(dto.password);
    const isActive = dto.isActive !== undefined ? dto.isActive : true;

    let newUser: AdminUserItemDto;
    try {
      [newUser] = await this.db
        .insert(users)
        .values({
          name: dto.name.trim(),
          email: normalizedEmail,
          passwordHash,
          role: dto.role,
          isActive,
        })
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        });
    } catch (error) {
      // Dos altas simultáneas con el mismo correo: la segunda choca con el índice único.
      if (isUniqueViolation(error)) {
        throw new ConflictException('El correo electrónico ya está registrado');
      }
      throw error;
    }

    // Sin el correo en los metadatos: la auditoría no debe conservar datos
    // personales que sobrevivirían a una solicitud de supresión.
    await this.auditService.record({
      actorUserId: actor.userId,
      actorRole: actor.role,
      eventType: 'USER_CREATED',
      targetType: 'user',
      targetId: newUser.id,
      outcome: 'SUCCESS',
      ip,
      metadata: {
        createdRole: dto.role,
        createdIsActive: isActive,
      },
    });

    return newUser;
  }

  async getUserById(userId: string): Promise<AdminUserItemDto> {
    const [user] = await this.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return user;
  }

  async updateUser(
    userId: string,
    dto: UpdateUserDto,
    actor: AuthenticatedUser,
    ip?: string,
  ): Promise<AdminUserItemDto> {
    let requiresSecurityInvalidation = false;
    let oldRole: string | undefined;
    let newRole: string | undefined;
    let oldIsActive: boolean | undefined;
    let newIsActive: boolean | undefined;

    const updatedUser = await this.db.transaction(async (tx) => {
      // Bloqueo de fila para lectura y actualización consistente
      const [existingUser] = await tx
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .for('update');

      if (!existingUser) {
        throw new NotFoundException('Usuario no encontrado');
      }

      oldRole = existingUser.role;
      oldIsActive = existingUser.isActive;

      const isDemotingAdmin =
        dto.role !== undefined &&
        dto.role !== 'ADMIN' &&
        existingUser.role === 'ADMIN';

      const isDeactivatingAdmin =
        dto.isActive === false &&
        existingUser.role === 'ADMIN' &&
        existingUser.isActive === true;

      if (isDemotingAdmin || isDeactivatingAdmin) {
        // Se bloquean TODAS las filas de administradores activos (no solo la
        // propia): dos peticiones simultáneas que degraden a administradores
        // distintos no pueden dejar el sistema sin ninguno.
        const activeAdmins = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)))
          .for('update');

        if (activeAdmins.length <= 1) {
          throw new ConflictException(
            'No se puede desactivar o degradar al último administrador activo del sistema',
          );
        }
      }

      const updateValues: Partial<typeof users.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (dto.name !== undefined) {
        updateValues.name = dto.name.trim();
      }

      if (dto.role !== undefined && dto.role !== existingUser.role) {
        updateValues.role = dto.role;
        newRole = dto.role;
        requiresSecurityInvalidation = true;
      }

      if (
        dto.isActive !== undefined &&
        dto.isActive !== existingUser.isActive
      ) {
        updateValues.isActive = dto.isActive;
        newIsActive = dto.isActive;
        requiresSecurityInvalidation = true;
      }

      if (dto.newPassword !== undefined) {
        updateValues.passwordHash = await hashPassword(dto.newPassword);
        requiresSecurityInvalidation = true;
      }

      // Si no hay cambios reales
      if (Object.keys(updateValues).length <= 1) {
        return existingUser;
      }

      const [res] = await tx
        .update(users)
        .set(updateValues)
        .where(eq(users.id, userId))
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        });

      if (requiresSecurityInvalidation) {
        await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(refreshTokens.userId, userId),
              sql`${refreshTokens.revokedAt} IS NULL`,
            ),
          );
      }

      return res;
    });

    // Acciones de seguridad post-transacción
    if (requiresSecurityInvalidation) {
      this.wsSessionRegistry.disconnectUser(
        userId,
        'Credenciales o permisos modificados por el administrador',
      );
    }

    // Auditoría de eventos
    if (newRole && newRole !== oldRole) {
      await this.auditService.record({
        actorUserId: actor.userId,
        actorRole: actor.role,
        eventType: 'ROLE_CHANGED',
        targetType: 'user',
        targetId: userId,
        outcome: 'SUCCESS',
        ip,
        metadata: {
          previousRole: oldRole,
          newRole,
        },
      });
    }

    if (newIsActive !== undefined && newIsActive !== oldIsActive) {
      await this.auditService.record({
        actorUserId: actor.userId,
        actorRole: actor.role,
        eventType: 'USER_STATUS_CHANGED',
        targetType: 'user',
        targetId: userId,
        outcome: 'SUCCESS',
        ip,
        metadata: {
          previousIsActive: oldIsActive,
          newIsActive,
        },
      });
    }

    if (dto.newPassword !== undefined) {
      await this.auditService.record({
        actorUserId: actor.userId,
        actorRole: actor.role,
        eventType: 'PASSWORD_RESET_BY_ADMIN',
        targetType: 'user',
        targetId: userId,
        outcome: 'SUCCESS',
        ip,
      });
    }

    return updatedUser;
  }
}
