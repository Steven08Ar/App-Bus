import { formatearInformeConsola } from '../src/carga/informe';
import {
  RecolectorMetricas,
  calcularPercentil,
  resumirLatencias,
} from '../src/carga/metricas';
import { ProtocoloCargaWs } from '../src/carga/protocolo';

describe('Cálculo de percentiles y métricas de carga', () => {
  test('calcularPercentil maneja vacío, un elemento, rango 1..100 y errores', () => {
    expect(calcularPercentil([], 50)).toBeNull();
    expect(calcularPercentil([42], 50)).toBe(42);
    expect(calcularPercentil([42], 99)).toBe(42);

    const unoACien = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(calcularPercentil(unoACien, 50)).toBe(50);
    expect(calcularPercentil(unoACien, 95)).toBe(95);
    expect(calcularPercentil(unoACien, 99)).toBe(99);
    expect(calcularPercentil(unoACien, 100)).toBe(100);

    expect(() => calcularPercentil(unoACien, -1)).toThrow();
    expect(() => calcularPercentil(unoACien, 101)).toThrow();
  });

  test('resumirLatencias ordena muestras desordenadas y calcula min, promedio, p50, p95, p99 y max', () => {
    expect(resumirLatencias([])).toEqual({
      muestras: 0,
      min: null,
      promedio: null,
      p50: null,
      p95: null,
      p99: null,
      max: null,
    });

    const resumen = resumirLatencias([40, 10, 50, 20, 30]);
    expect(resumen).toEqual({
      muestras: 5,
      min: 10,
      promedio: 30,
      p50: 30,
      p95: 50,
      p99: 50,
      max: 50,
    });
  });

  test('RecolectorMetricas contabiliza conexiones, desconexiones, mensajes por cliente y latencias', () => {
    const recolector = new RecolectorMetricas();

    recolector.registrarIntento();
    recolector.registrarConexionExitosa(0);
    recolector.registrarIntento();
    recolector.registrarConexionExitosa(1);
    recolector.registrarIntento();
    recolector.registrarConexionExitosa(2);
    recolector.registrarIntento();
    recolector.registrarConexionFallida('Cliente 4: UNAUTHORIZED');

    recolector.registrarMensaje(0, 1000, 1015);
    recolector.registrarMensaje(0, 2000, 2025);
    recolector.registrarMensaje(1, 3000, 2990);
    recolector.registrarDesconexionInesperada('Cliente 2: código 1006');

    const informe = recolector.construirInforme(10_000, 15_000, {
      clientesObjetivo: 4,
      duracionSolicitadaSegundos: 5,
      rampaSegundos: 1,
      escalonamientoMs: 100,
      wsUrl: 'ws://localhost:3000/ws',
      tipoEvento: 'bus.position.updated',
      suscripcionActiva: true,
      tokenConfigurado: true,
    });

    expect(informe.duracionRealMs).toBe(5000);
    expect(informe.conexiones).toEqual({
      intentadas: 4,
      exitosas: 3,
      fallidas: 1,
      desconexionesInesperadas: 1,
    });
    expect(informe.mensajesPorCliente).toEqual({
      total: 3,
      min: 0,
      promedio: 1,
      max: 2,
      clientesSinMensajes: 1,
    });
    expect(informe.latenciaMs).toEqual({
      muestras: 3,
      min: 0,
      promedio: 13.33,
      p50: 15,
      p95: 25,
      p99: 25,
      max: 25,
    });
    expect(informe.erroresMuestra).toHaveLength(2);

    const texto = formatearInformeConsola(informe);
    expect(texto).toContain('INFORME DE PRUEBA DE CARGA WEBSOCKET');
    expect(texto).toContain('p50=15.00 ms');
    expect(texto).toContain('Token Bearer        : configurado');
  });

  test('ProtocoloCargaWs construye auth, route.subscribe y extrae lastPositionAt de bus.position.updated', () => {
    const protocolo = new ProtocoloCargaWs({
      routeIds: ['00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000102'],
    });

    expect(JSON.parse(protocolo.construirMensajeAuth('jwt-ficticio'))).toEqual({
      type: 'auth',
      data: { accessToken: 'jwt-ficticio' },
    });

    const mensajesSub = protocolo.construirMensajesSuscripcion(0);
    expect(mensajesSub).toHaveLength(2);
    expect(JSON.parse(mensajesSub[0])).toEqual({
      type: 'route.subscribe',
      data: { routeId: '00000000-0000-4000-8000-000000000101' },
    });

    const sinSub = new ProtocoloCargaWs({ sinSuscripcion: true });
    expect(sinSub.construirMensajesSuscripcion(0)).toEqual([]);

    const msgActualizado = protocolo.procesarMensaje(
      JSON.stringify({
        type: 'bus.position.updated',
        data: {
          tripId: 't1',
          lastPositionAt: '2026-11-25T23:50:00.250Z',
        },
      }),
    );
    expect(msgActualizado.contabilizar).toBe(true);
    expect(msgActualizado.tipo).toBe('bus.position.updated');
    expect(msgActualizado.enviadoMs).toBe(Date.parse('2026-11-25T23:50:00.250Z'));

    const ignorado = protocolo.procesarMensaje(
      JSON.stringify({ type: 'route.subscribed', data: { routeId: 'r1' } }),
    );
    expect(ignorado.contabilizar).toBe(false);
    expect(ignorado.tipo).toBe('route.subscribed');

    const comodin = new ProtocoloCargaWs({ tipoEvento: '*' });
    const msgEpoch = comodin.procesarMensaje(JSON.stringify({ type: 'ping', enviadoEn: 123456 }));
    expect(msgEpoch).toMatchObject({
      contabilizar: true,
      enviadoMs: 123456,
      tipo: 'ping',
    });
  });
});
