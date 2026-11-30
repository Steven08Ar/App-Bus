import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { users } from '../db/schema';
import { WsSessionRegistry } from '../ws/ws-session.registry';
import {
  AccessTokenPayload,
  AuthenticatedUser,
  ROLES,
  Role,
} from './auth.types';

/** Único algoritmo aceptado para los tokens de acceso (evita confusión de algoritmo). */
export const JWT_ALGORITHM = 'HS256' as const;

@Injectable()
export class AccessTokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly wsSessionRegistry: WsSessionRegistry,
  ) {}

  async verifyToken(token: string): Promise<AccessTokenPayload> {
    try {
      const payload = await this.jwtService.verifyAsync<
        Record<string, unknown>
      >(token, {
        secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
        algorithms: [JWT_ALGORITHM],
      });
      const sub = payload.sub;
      const role = payload.role;
      const jti = payload.jti;
      if (
        typeof sub !== 'string' ||
        sub.length === 0 ||
        typeof jti !== 'string' ||
        jti.length === 0 ||
        typeof role !== 'string' ||
        !(ROLES as readonly string[]).includes(role)
      ) {
        throw new UnauthorizedException('Token de acceso inválido');
      }
      return {
        sub,
        role: role as Role,
        jti,
        iat: typeof payload.iat === 'number' ? payload.iat : undefined,
        exp: typeof payload.exp === 'number' ? payload.exp : undefined,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      throw new UnauthorizedException('Token de acceso inválido o expirado');
    }
  }

  async verifyActiveUser(token: string): Promise<AuthenticatedUser> {
    const payload = await this.verifyToken(token);
    const [user] = await this.db
      .select({
        id: users.id,
        role: users.role,
        email: users.email,
        name: users.name,
        isActive: users.isActive,
      })
      .from(users)
      .where(eq(users.id, payload.sub))
      .limit(1);

    if (!user) {
      throw new UnauthorizedException('Usuario no autorizado');
    }

    if (!user.isActive) {
      this.wsSessionRegistry.disconnectUser(
        user.id,
        'La cuenta de usuario está inactiva',
      );
      throw new ForbiddenException('La cuenta de usuario está inactiva');
    }

    if (user.role !== payload.role) {
      this.wsSessionRegistry.disconnectUser(
        user.id,
        'Los permisos de la sesión han cambiado',
      );
      throw new ForbiddenException('Los permisos de la sesión han cambiado');
    }

    return {
      userId: user.id,
      role: user.role,
      email: user.email,
      name: user.name,
      tokenExpiresAt:
        payload.exp !== undefined ? payload.exp * 1000 : undefined,
    };
  }
}
