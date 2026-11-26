import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { users } from '../db/schema';
import {
  AccessTokenPayload,
  AuthenticatedUser,
  ROLES,
  Role,
} from './auth.types';

@Injectable()
export class AccessTokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
  ) {}

  async verifyToken(token: string): Promise<AccessTokenPayload> {
    try {
      const payload = await this.jwtService.verifyAsync<
        Record<string, unknown>
      >(token, {
        secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });
      const sub = payload.sub;
      const role = payload.role;
      if (
        typeof sub !== 'string' ||
        sub.length === 0 ||
        typeof role !== 'string' ||
        !(ROLES as readonly string[]).includes(role)
      ) {
        throw new UnauthorizedException('Token de acceso inválido');
      }
      return {
        sub,
        role: role as Role,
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
        active: users.active,
      })
      .from(users)
      .where(eq(users.id, payload.sub))
      .limit(1);

    if (!user || !user.active) {
      throw new UnauthorizedException('Usuario inactivo o no autorizado');
    }

    return {
      userId: user.id,
      role: user.role,
      email: user.email,
      name: user.name,
    };
  }
}
