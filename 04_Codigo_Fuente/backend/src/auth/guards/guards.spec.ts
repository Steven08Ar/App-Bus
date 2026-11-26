import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { DrizzleDb } from '../../db/database.module';
import { AccessTokenService } from '../access-token.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';

describe('Guardas y verificación de acceso', () => {
  const createHttpContext = (
    headers: Record<string, string>,
    user?: unknown,
  ): ExecutionContext => {
    const request: Record<string, unknown> = { headers, user };
    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
      getHandler: () => (() => undefined) as unknown,
      getClass: () => class Dummy {} as unknown,
    } as unknown as ExecutionContext;
  };

  it('JwtAuthGuard extrae el Bearer token y adjunta el usuario al request', async () => {
    const expectedUser = {
      userId: 'u-1',
      role: 'USUARIO' as const,
      email: 'u@ejemplo.edu.co',
      name: 'Usuario',
    };
    const verifyActiveUser = jest.fn().mockResolvedValue(expectedUser);
    const guard = new JwtAuthGuard({
      verifyActiveUser,
    } as unknown as AccessTokenService);

    const ctx = createHttpContext({ authorization: 'Bearer mi-token' });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(verifyActiveUser).toHaveBeenCalledWith('mi-token');
    expect(ctx.switchToHttp().getRequest<{ user: unknown }>().user).toEqual(
      expectedUser,
    );
  });

  it('JwtAuthGuard rechaza peticiones sin token válido', async () => {
    const guard = new JwtAuthGuard({} as unknown as AccessTokenService);
    await expect(guard.canActivate(createHttpContext({}))).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(
      guard.canActivate(createHttpContext({ authorization: 'Basic abc' })),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('RolesGuard permite cuando el rol coincide y rechaza con 403 si no coincide', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(['ADMIN', 'BUS']),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);

    expect(
      guard.canActivate(createHttpContext({}, { userId: '1', role: 'ADMIN' })),
    ).toBe(true);
    expect(
      guard.canActivate(createHttpContext({}, { userId: '2', role: 'BUS' })),
    ).toBe(true);
    expect(() =>
      guard.canActivate(
        createHttpContext({}, { userId: '3', role: 'USUARIO' }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('AccessTokenService rechaza usuarios inactivos aunque el JWT sea válido', async () => {
    const jwtService = {
      verifyAsync: jest.fn().mockResolvedValue({ sub: 'u-1', role: 'USUARIO' }),
    } as unknown as JwtService;
    const configService = {
      getOrThrow: jest
        .fn()
        .mockReturnValue('secreto-de-prueba-con-mas-de-32-caracteres'),
    } as unknown as ConfigService;

    const selectLimit = jest.fn().mockResolvedValue([
      {
        id: 'u-1',
        role: 'USUARIO',
        email: 'u@ejemplo.edu.co',
        name: 'Inactivo',
        active: false,
      },
    ]);
    const selectWhere = jest.fn().mockReturnValue({ limit: selectLimit });
    const selectFrom = jest.fn().mockReturnValue({ where: selectWhere });
    const db = {
      select: jest.fn().mockReturnValue({ from: selectFrom }),
    } as unknown as DrizzleDb;

    const service = new AccessTokenService(jwtService, configService, db);

    await expect(service.verifyActiveUser('jwt-valido')).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
