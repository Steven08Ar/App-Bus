import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { AdaptadorWebSocket } from '../src/adaptadores/websocket';
import { EjecutorCargaWs } from '../src/carga/clienteCarga';
import { ConfigCarga } from '../src/carga/config';
import { guardarInformeJson } from '../src/carga/informe';
import { ServidorWsFalso } from '../src/carga/servidorFalso';
import { EventoPosicion } from '../src/tipos';

function crearConfigCarga(wsUrl: string, overrides: Partial<ConfigCarga> = {}): ConfigCarga {
  return {
    clientes: 5,
    duracionSegundos: 0.45,
    rampaSegundos: 0.1,
    escalonamientoMs: 15,
    wsUrl,
    token: 'token-ficticio-pruebas',
    suscripcionPersonalizada: null,
    tipoSuscripcion: 'suscribir',
    sinSuscripcion: false,
    tipoEvento: 'bus.posicion',
    timeoutConexionMs: 3000,
    rutaSalida: null,
    ...overrides,
  };
}

describe('Integración de carga WebSocket contra ServidorWsFalso', () => {
  test('conecta clientes escalonados, recibe difusión simulada y calcula latencias sin errores', async () => {
    const servidor = new ServidorWsFalso({
      puerto: 0,
      ruta: '/ws',
      tokenRequerido: 'token-ficticio-pruebas',
      activarSimuladorInterno: true,
      intervaloSimuladorMs: 60,
      cantidadBuses: 3,
      rutaDatos: path.resolve(__dirname, '../datos'),
    });

    const url = await servidor.iniciar();

    try {
      const ejecutor = new EjecutorCargaWs(crearConfigCarga(url, { clientes: 6 }));
      const informe = await ejecutor.ejecutar();

      expect(informe.conexiones.intentadas).toBe(6);
      expect(informe.conexiones.exitosas).toBe(6);
      expect(informe.conexiones.fallidas).toBe(0);
      expect(informe.conexiones.desconexionesInesperadas).toBe(0);
      expect(informe.mensajesPorCliente.total).toBeGreaterThanOrEqual(6);
      expect(informe.mensajesPorCliente.min).toBeGreaterThanOrEqual(1);
      expect(informe.mensajesPorCliente.clientesSinMensajes).toBe(0);
      expect(informe.latenciaMs.muestras).toBeGreaterThanOrEqual(6);
      expect(informe.latenciaMs.p50).not.toBeNull();
      expect(informe.latenciaMs.p95).not.toBeNull();
      expect(informe.latenciaMs.p99).not.toBeNull();
      expect(informe.latenciaMs.max).not.toBeNull();
      expect(informe.latenciaMs.p95!).toBeGreaterThanOrEqual(informe.latenciaMs.p50!);
      expect(informe.latenciaMs.max!).toBeGreaterThanOrEqual(informe.latenciaMs.p99!);

      const carpetaTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'carga-ws-'));
      const rutaJson = path.join(carpetaTmp, 'informe-prueba.json');
      try {
        guardarInformeJson(rutaJson, informe);
        const contenido = fs.readFileSync(rutaJson, 'utf8');
        expect(contenido).not.toContain('token-ficticio-pruebas');
        const parseado = JSON.parse(contenido) as typeof informe;
        expect(parseado.configuracion.tokenConfigurado).toBe(true);
        expect(parseado.conexiones.exitosas).toBe(6);
      } finally {
        fs.rmSync(carpetaTmp, { recursive: true, force: true });
      }
    } finally {
      await servidor.detener();
    }
  });

  test('rechaza clientes con token inválido y retransmite eventos desde AdaptadorWebSocket', async () => {
    const servidor = new ServidorWsFalso({
      puerto: 0,
      ruta: '/ws',
      tokenRequerido: 'token-secreto-valido',
      activarSimuladorInterno: false,
    });

    const url = await servidor.iniciar();

    try {
      const ejecutorInvalido = new EjecutorCargaWs(
        crearConfigCarga(url, {
          clientes: 3,
          duracionSegundos: 0.2,
          escalonamientoMs: 10,
          token: 'token-incorrecto',
        }),
      );
      const informeFallido = await ejecutorInvalido.ejecutar();
      expect(informeFallido.conexiones.exitosas).toBe(0);
      expect(informeFallido.conexiones.fallidas).toBe(3);

      const adaptadorEmisor = new AdaptadorWebSocket({
        wsUrl: url,
        token: 'token-secreto-valido',
        tipoMensaje: 'bus.posicion',
      });
      await adaptadorEmisor.conectar();

      const evento: EventoPosicion = {
        busId: '00000000-0000-4000-8000-000000000201',
        placa: 'TST-001',
        rutaId: '00000000-0000-4000-8000-000000000101',
        rutaCodigo: 'R-FICT-01',
        posicion: { lat: 7.15, lng: -73.12 },
        velocidadKmh: 32,
        rumboGrados: 135,
        enParada: false,
        paradaActualId: null,
        paradaActualNombre: null,
        progresoRuta: 0.1,
        timestamp: new Date().toISOString(),
      };

      const ejecutorValido = new EjecutorCargaWs(
        crearConfigCarga(url, {
          clientes: 2,
          duracionSegundos: 0.35,
          escalonamientoMs: 10,
          token: 'token-secreto-valido',
        }),
      );

      const promesaCarga = ejecutorValido.ejecutar();
      setTimeout(() => {
        void adaptadorEmisor.enviarPosicion({
          ...evento,
          timestamp: new Date().toISOString(),
        });
      }, 120);

      const informeValido = await promesaCarga;
      await adaptadorEmisor.desconectar();

      expect(servidor.mensajesRecibidosExternos).toBe(1);
      expect(informeValido.conexiones.exitosas).toBe(2);
      expect(informeValido.mensajesPorCliente.total).toBe(2);
      expect(informeValido.latenciaMs.muestras).toBe(2);
    } finally {
      await servidor.detener();
    }
  });
});
