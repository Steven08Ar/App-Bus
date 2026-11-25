import { AdaptadorHttp } from '../src/adaptadores/http';
import { ClienteSesionBackend } from '../src/adaptadores/sesionBackend';
import { AdaptadorWebSocket } from '../src/adaptadores/websocket';
import { EjecutorCargaWs } from '../src/carga/clienteCarga';
import { ServidorWsFalso } from '../src/carga/servidorFalso';
import { EventoPosicion } from '../src/tipos';

function crearEvento(secuencia: number): EventoPosicion {
  return {
    busId: '00000000-0000-4000-8000-000000000201',
    placa: 'TST-001',
    rutaId: '00000000-0000-4000-8000-000000000101',
    rutaCodigo: 'R-FICT-01',
    posicion: { lat: 7.152 + secuencia * 0.0001, lng: -73.1285 },
    velocidadKmh: 36,
    rumboGrados: 135,
    enParada: false,
    paradaActualId: null,
    paradaActualNombre: null,
    progresoRuta: 0.1 * secuencia,
    timestamp: new Date().toISOString(),
  };
}

describe('Contrato API v1 y WebSocket contra ServidorWsFalso', () => {
  test('login BUS, trips/start, envío HTTP individual, refresco tras 401 y trips/end', async () => {
    const servidor = new ServidorWsFalso({
      puerto: 0,
      emailEsperado: 'bus.prueba@universidad.invalid',
      passwordEsperada: 'ClaveFicticia2026!',
      activarSimuladorInterno: false,
    });
    await servidor.iniciar();

    try {
      const sesion = new ClienteSesionBackend({
        urlBase: servidor.obtenerUrlHttp(),
        email: 'bus.prueba@universidad.invalid',
        password: 'ClaveFicticia2026!',
      });
      const adaptador = new AdaptadorHttp({
        urlBase: servidor.obtenerUrlHttp(),
        sesion,
      });

      await adaptador.conectar();
      expect(servidor.loginsRecibidos).toBe(1);

      await adaptador.enviarPosicion(crearEvento(1));
      expect(servidor.obtenerViajes()).toHaveLength(1);
      expect(servidor.obtenerViajes()[0].status).toBe('EN_CURSO');

      // Simula expiración del accessToken en el servidor para validar /auth/refresh y reintento
      servidor.invalidarAccessTokensActivos();
      await adaptador.enviarPosicion(crearEvento(2));

      expect(servidor.refrescosRecibidos).toBe(1);
      expect(servidor.posicionesHttpRecibidas).toHaveLength(2);
      expect(servidor.posicionesHttpRecibidas[0].clientPointId).not.toBe(
        servidor.posicionesHttpRecibidas[1].clientPointId,
      );
      expect(servidor.posicionesHttpRecibidas[0].source).toBe('PHONE');

      await adaptador.desconectar();
      expect(servidor.obtenerViajes()[0].status).toBe('FINALIZADO');
    } finally {
      await servidor.detener();
    }
  });

  test('HTTP /positions/batch acumula según tamaño de lote y vacía remanente al desconectar', async () => {
    const servidor = new ServidorWsFalso({
      puerto: 0,
      emailEsperado: 'bus.prueba@universidad.invalid',
      passwordEsperada: 'ClaveFicticia2026!',
      activarSimuladorInterno: false,
    });
    await servidor.iniciar();

    try {
      const adaptador = new AdaptadorHttp({
        urlBase: servidor.obtenerUrlHttp(),
        email: 'bus.prueba@universidad.invalid',
        password: 'ClaveFicticia2026!',
        tamanoLote: 3,
      });

      await adaptador.conectar();
      for (let i = 1; i <= 5; i += 1) {
        await adaptador.enviarPosicion(crearEvento(i));
      }

      // Al enviar 5 con lote de 3, solo el primer bloque de 3 se envió todavía
      expect(servidor.lotesRecibidos).toHaveLength(1);
      expect(servidor.lotesRecibidos[0].cantidad).toBe(3);

      // Al desconectar debe vaciar las 2 restantes antes de finalizar el viaje
      await adaptador.desconectar();
      expect(servidor.lotesRecibidos).toHaveLength(2);
      expect(servidor.lotesRecibidos[1].cantidad).toBe(2);
      expect(servidor.posicionesHttpRecibidas).toHaveLength(5);
      expect(servidor.obtenerViajes()[0].status).toBe('FINALIZADO');
    } finally {
      await servidor.detener();
    }
  });

  test('WS bus.position con refresco proactivo auth.refresh y entrega de bus.position.updated a clientes de carga', async () => {
    const servidor = new ServidorWsFalso({
      puerto: 0,
      emailEsperado: 'bus.prueba@universidad.invalid',
      passwordEsperada: 'ClaveFicticia2026!',
      ttlTokenSegundos: 2,
      activarSimuladorInterno: false,
    });
    await servidor.iniciar();

    try {
      const sesion = new ClienteSesionBackend({
        urlBase: servidor.obtenerUrlHttp(),
        email: 'bus.prueba@universidad.invalid',
        password: 'ClaveFicticia2026!',
        margenRefrescoSegundos: 5, // Fuerza refresco proactivo antes del siguiente envío
      });

      const adaptadorWs = new AdaptadorWebSocket({
        wsUrl: servidor.obtenerUrl(),
        sesion,
      });

      await adaptadorWs.conectar();

      const ejecutorCarga = new EjecutorCargaWs({
        clientes: 3,
        duracionSegundos: 0.45,
        rampaSegundos: 0.05,
        escalonamientoMs: 10,
        wsUrl: servidor.obtenerUrl(),
        urlBase: servidor.obtenerUrlHttp(),
        token: '',
        email: 'bus.prueba@universidad.invalid',
        password: 'ClaveFicticia2026!',
        sinAuth: false,
        routeIds: ['00000000-0000-4000-8000-000000000101'],
        suscripcionPersonalizada: null,
        tipoSuscripcion: 'route.subscribe',
        sinSuscripcion: false,
        tipoEvento: 'bus.position.updated',
        timeoutConexionMs: 3000,
        rutaSalida: null,
      });

      const promesaInforme = ejecutorCarga.ejecutar();

      setTimeout(() => {
        void (async () => {
          await adaptadorWs.enviarPosicion(crearEvento(1));
          await adaptadorWs.enviarPosicion(crearEvento(2));
        })();
      }, 180);

      const informe = await promesaInforme;
      await adaptadorWs.desconectar();

      expect(servidor.refrescosRecibidos).toBeGreaterThanOrEqual(1);
      expect(servidor.authRefreshWsRecibidos).toBeGreaterThanOrEqual(1);
      expect(servidor.posicionesWsRecibidas).toHaveLength(2);
      expect(servidor.posicionesWsRecibidas[0]).toMatchObject({
        speedMps: 10,
        headingDeg: 135,
        source: 'PHONE',
      });
      expect(servidor.obtenerViajes()[0].status).toBe('FINALIZADO');

      expect(informe.conexiones.exitosas).toBe(3);
      expect(informe.conexiones.fallidas).toBe(0);
      expect(informe.mensajesPorCliente.total).toBe(6);
      expect(informe.latenciaMs.muestras).toBe(6);
      expect(informe.latenciaMs.max).not.toBeNull();
    } finally {
      await servidor.detener();
    }
  });
});
