import { ConfigService } from '@nestjs/config';
import { SecurityAuditService } from '../audit/security-audit.service';
import type { DrizzleDb } from '../db/database.module';
import { PrivacyRegistry } from '../privacy-registry/privacy-registry.service';
import { WsSessionRegistry } from '../ws/ws-session.registry';
import { mergeExportSection, PrivacyService } from './privacy.service';

describe('mergeExportSection', () => {
  const base = () => ({
    exportedAt: 'x',
    account: { id: 'u1' },
    consents: [],
    activeSessionsCount: 1,
    privacyRequests: [],
  });

  it('reparte un objeto en el nivel superior (forma del contrato para viajes)', () => {
    const result: Record<string, unknown> = base();
    mergeExportSection(result, 'trips', {
      assignedBuses: [{ code: 'BUS-01' }],
      operatedTrips: [],
    });
    expect(result.assignedBuses).toEqual([{ code: 'BUS-01' }]);
    expect(result.operatedTrips).toEqual([]);
  });

  it('pone una lista bajo la clave del contribuyente (abordajes)', () => {
    const result: Record<string, unknown> = base();
    mergeExportSection(result, 'boardings', [{ boardingId: 'b1' }]);
    expect(result.boardings).toEqual([{ boardingId: 'b1' }]);
  });

  it('ignora secciones vacías (undefined o null)', () => {
    const result: Record<string, unknown> = base();
    mergeExportSection(result, 'account', undefined);
    mergeExportSection(result, 'otro', null);
    expect(Object.keys(result)).toEqual(Object.keys(base()));
  });

  it('nunca sobrescribe las claves propias del paquete ni las de otro contribuyente', () => {
    const result: Record<string, unknown> = base();
    mergeExportSection(result, 'malicioso', {
      account: { id: 'otra-persona' },
      consents: ['x'],
    });
    mergeExportSection(result, 'boardings', [1]);
    mergeExportSection(result, 'boardings2', { boardings: [2] });

    expect(result.account).toEqual({ id: 'u1' });
    expect(result.consents).toEqual([]);
    expect(result['malicioso.account']).toEqual({ id: 'otra-persona' });
    expect(result.boardings).toEqual([1]);
    expect(result['boardings2.boardings']).toEqual([2]);
  });
});

describe('PrivacyService.subjectRefHash', () => {
  const service = new PrivacyService(
    {} as DrizzleDb,
    {
      getOrThrow: () => 'secreto-hmac-de-prueba-con-longitud',
    } as unknown as ConfigService,
    new PrivacyRegistry(),
    {} as SecurityAuditService,
    {} as WsSessionRegistry,
  );

  it('es HMAC-SHA256 en hexadecimal (64 caracteres) y no contiene el correo', () => {
    const hash = service.subjectRefHash('persona@ejemplo.invalid');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain('persona');
  });

  it('es estable y no distingue mayúsculas ni espacios', () => {
    expect(service.subjectRefHash(' Persona@Ejemplo.INVALID ')).toBe(
      service.subjectRefHash('persona@ejemplo.invalid'),
    );
  });
});
