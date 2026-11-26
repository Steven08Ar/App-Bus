import * as path from 'node:path';
import { ServidorWsFalso } from '../src/carga/servidorFalso';
import {
  ejecutarSimulacionPostSiembra,
  sembrarDatosEnBackend,
} from '../src/sembrar/sembrador';

describe('Siembra idempotente de datos ficticios y --simular contra servidor falso', () => {
  const rutaDatos = path.resolve(__dirname, '../datos');

  test('siembra paradas, rutas, secuencias, cuentas BUS y buses, y es idempotente al repetir', async () => {
    const servidor = new ServidorWsFalso({
      puerto: 0,
      emailEsperado: 'admin.prueba@universidad.invalid',
      passwordEsperada: 'AdminFicticio2026!',
      activarSimuladorInterno: false,
    });
    await servidor.iniciar();

    try {
      const primera = await sembrarDatosEnBackend({
        urlBase: servidor.obtenerUrlHttp(),
        emailAdmin: 'admin.prueba@universidad.invalid',
        passwordAdmin: 'AdminFicticio2026!',
        rutaDatos,
      });

      expect(primera.paradas).toEqual({ creados: 22, existentes: 0 });
      expect(primera.rutas).toEqual({ creados: 3, existentes: 0 });
      expect(primera.secuenciasActualizadas).toBe(3);
      expect(primera.usuariosBus).toEqual({ creados: 3, existentes: 0 });
      expect(primera.buses).toEqual({ creados: 3, existentes: 0 });

      expect(servidor.paradasAdmin.size).toBe(22);
      expect(servidor.rutasAdmin.size).toBe(3);
      expect(servidor.usuariosAdmin.size).toBe(3);
      expect(servidor.busesAdmin.size).toBe(3);

      const correos = primera.credencialesBus.map((c) => c.email).sort();
      expect(correos).toEqual([
        'bus-tst-001@ejemplo.invalid',
        'bus-tst-002@ejemplo.invalid',
        'bus-tst-003@ejemplo.invalid',
      ]);

      const claves = primera.credencialesBus.map((c) => c.passwordGenerada);
      expect(claves.every((p) => typeof p === 'string' && p.length >= 16)).toBe(true);
      expect(new Set(claves).size).toBe(3);

      for (const ruta of servidor.rutasAdmin.values()) {
        expect(ruta.stops.length).toBeGreaterThanOrEqual(7);
        expect(ruta.stops[0].sequence).toBe(1);
        expect(ruta.stops[0].estimatedOffsetSeconds).toBe(0);
      }

      // Segunda corrida: idempotente, no debe duplicar ni generar claves nuevas
      const segunda = await sembrarDatosEnBackend({
        urlBase: servidor.obtenerUrlHttp(),
        emailAdmin: 'admin.prueba@universidad.invalid',
        passwordAdmin: 'AdminFicticio2026!',
        rutaDatos,
      });

      expect(segunda.paradas).toEqual({ creados: 0, existentes: 22 });
      expect(segunda.rutas).toEqual({ creados: 0, existentes: 3 });
      expect(segunda.secuenciasActualizadas).toBe(3);
      expect(segunda.usuariosBus).toEqual({ creados: 0, existentes: 3 });
      expect(segunda.buses).toEqual({ creados: 0, existentes: 3 });
      expect(segunda.credencialesBus.every((c) => c.passwordGenerada === null)).toBe(true);

      expect(servidor.paradasAdmin.size).toBe(22);
      expect(servidor.rutasAdmin.size).toBe(3);
      expect(servidor.usuariosAdmin.size).toBe(3);
      expect(servidor.busesAdmin.size).toBe(3);
    } finally {
      await servidor.detener();
    }
  });

  test('tras sembrar arranca el simulador en modo WS y HTTP usando las cuentas BUS generadas', async () => {
    const servidor = new ServidorWsFalso({
      puerto: 0,
      emailEsperado: 'admin.prueba@universidad.invalid',
      passwordEsperada: 'AdminFicticio2026!',
      activarSimuladorInterno: false,
    });
    await servidor.iniciar();

    try {
      const resultado = await sembrarDatosEnBackend({
        urlBase: servidor.obtenerUrlHttp(),
        emailAdmin: 'admin.prueba@universidad.invalid',
        passwordAdmin: 'AdminFicticio2026!',
        rutaDatos,
      });

      const pasosWs = await ejecutarSimulacionPostSiembra(resultado, {
        urlBase: servidor.obtenerUrlHttp(),
        wsUrl: servidor.obtenerUrl(),
        modo: 'ws',
        intervaloMs: 60,
        pasosMaximos: 2,
      });

      expect(pasosWs).toBe(2);
      // 3 buses x 2 pasos = 6 posiciones WS
      expect(servidor.posicionesWsRecibidas).toHaveLength(6);
      const viajesTrasWs = servidor.obtenerViajes();
      expect(viajesTrasWs).toHaveLength(3);
      expect(viajesTrasWs.every((v) => v.status === 'FINALIZADO')).toBe(true);

      const pasosHttp = await ejecutarSimulacionPostSiembra(resultado, {
        urlBase: servidor.obtenerUrlHttp(),
        wsUrl: servidor.obtenerUrl(),
        modo: 'http',
        intervaloMs: 60,
        pasosMaximos: 2,
      });

      expect(pasosHttp).toBe(2);
      expect(servidor.posicionesHttpRecibidas).toHaveLength(6);
      const viajesTotales = servidor.obtenerViajes();
      expect(viajesTotales).toHaveLength(6);
      expect(viajesTotales.every((v) => v.status === 'FINALIZADO')).toBe(true);
    } finally {
      await servidor.detener();
    }
  });
});
