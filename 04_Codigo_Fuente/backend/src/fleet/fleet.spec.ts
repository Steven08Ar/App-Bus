import {
  BadRequestException,
  ExecutionContext,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { DrizzleDb } from '../db/database.module';
import { FleetService } from './fleet.service';
import { OperatingArea } from './spatial';

describe('FleetModule (Unit)', () => {
  const mockConfig = {
    get: jest.fn((key: string, defaultValue?: number) => defaultValue),
  } as unknown as ConfigService;
  const operatingArea = new OperatingArea(mockConfig);

  const createHttpContext = (role?: string): ExecutionContext => {
    const request = { user: role ? { role } : undefined };
    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
      getHandler: () => (() => undefined) as unknown,
      getClass: () => class Dummy {} as unknown,
    } as unknown as ExecutionContext;
  };

  describe('Envolvente geográfica (OperatingArea)', () => {
    it('acepta coordenadas dentro del área metropolitana de Bucaramanga', () => {
      const coordValida = { lat: 7.1193, lng: -73.1227 };
      expect(() => {
        operatingArea.assert(coordValida);
      }).not.toThrow();
    });

    it('rechaza coordenadas con latitud por debajo del mínimo (6.85)', () => {
      expect(() => {
        operatingArea.assert({ lat: 6.84, lng: -73.12 });
      }).toThrow(UnprocessableEntityException);
    });

    it('rechaza coordenadas con latitud por encima del máximo (7.35)', () => {
      expect(() => {
        operatingArea.assert({ lat: 7.36, lng: -73.12 });
      }).toThrow(UnprocessableEntityException);
    });

    it('rechaza coordenadas con longitud por debajo del mínimo (-73.35)', () => {
      expect(() => {
        operatingArea.assert({ lat: 7.119, lng: -73.36 });
      }).toThrow(UnprocessableEntityException);
    });

    it('rechaza coordenadas con longitud por encima del máximo (-72.95)', () => {
      expect(() => {
        operatingArea.assert({ lat: 7.119, lng: -72.94 });
      }).toThrow(UnprocessableEntityException);
    });
  });

  describe('Secuencia de paradas (replaceRouteStops)', () => {
    let fleetService: FleetService;

    beforeEach(() => {
      const mockDb = {
        transaction: jest.fn(),
      } as unknown as DrizzleDb;
      fleetService = new FleetService(mockDb, operatingArea);
    });

    it('rechaza con BadRequestException si las secuencias no son consecutivas desde 1', async () => {
      await expect(
        fleetService.replaceRouteStops('00000000-0000-4000-8000-000000000001', {
          stops: [
            { stopId: '00000000-0000-4000-8000-000000000010', sequence: 2 },
            { stopId: '00000000-0000-4000-8000-000000000011', sequence: 3 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rechaza con BadRequestException si hay secuencias repetidas o con saltos', async () => {
      await expect(
        fleetService.replaceRouteStops('00000000-0000-4000-8000-000000000001', {
          stops: [
            { stopId: '00000000-0000-4000-8000-000000000010', sequence: 1 },
            { stopId: '00000000-0000-4000-8000-000000000011', sequence: 1 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Permisos y RBAC en catálogo de flota', () => {
    let rolesGuard: RolesGuard;
    let reflector: Reflector;

    beforeEach(() => {
      reflector = new Reflector();
      rolesGuard = new RolesGuard(reflector);
    });

    it('permite acceso si no se especifican roles', () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
      const context = createHttpContext('USUARIO');
      expect(rolesGuard.canActivate(context)).toBe(true);
    });

    it('bloquea acceso con ForbiddenException si el usuario no tiene rol ADMIN en endpoints protegidos', () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['ADMIN']);
      const context = createHttpContext('USUARIO');
      expect(() => rolesGuard.canActivate(context)).toThrow();
    });

    it('permite acceso si el usuario tiene rol ADMIN en endpoints protegidos', () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['ADMIN']);
      const context = createHttpContext('ADMIN');
      expect(rolesGuard.canActivate(context)).toBe(true);
    });
  });
});
