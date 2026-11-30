import { AdaptadorConsola } from '../src/adaptadores/consola';
import { AdaptadorHttp } from '../src/adaptadores/http';
import { AdaptadorWebSocket, SocketMinimo } from '../src/adaptadores/websocket';
import { EventoPosicion } from '../src/tipos';

const eventoEjemplo: EventoPosicion = {
  busId: '00000000-0000-4000-8000-000000000201',
  placa: 'TST-001',
  rutaId: '00000000-0000-4000-8000-000000000101',
  rutaCodigo: 'R-FICT-01',
  posicion: { lat: 7.152, lng: -73.1285 },
  velocidadKmh: 36,
  rumboGrados: 135.2,
  enParada: false,
  paradaActualId: null,
  paradaActualNombre: null,
  progresoRuta: 0.25,
  timestamp: '2026-11-25T23:00:00.000Z',
};

describe('Adaptadores de transporte', () => {
  test('AdaptadorConsola imprime ciclo de vida y posiciones en ruta y en parada', async () => {
    const lineas: string[] = [];
    const adaptador = new AdaptadorConsola((linea) => lineas.push(linea));

    await adaptador.conectar();
    await adaptador.enviarPosicion(eventoEjemplo);
    await adaptador.enviarPosicion({
      ...eventoEjemplo,
      velocidadKmh: 0,
      enParada: true,
      paradaActualId: 'p1',
      paradaActualNombre: 'Terminal Prueba Norte',
    });
    await adaptador.desconectar();

    expect(lineas).toHaveLength(4);
    expect(lineas[1]).toContain('TST-001');
    expect(lineas[1]).toContain('EN RUTA 36.0 km/h');
    expect(lineas[2]).toContain('EN PARADA (Terminal Prueba Norte)');
  });

  test('AdaptadorHttp inicia viaje, envía posición según contrato y finaliza al desconectar', async () => {
    const llamadas: Array<{ url: string; method: string; body: unknown; auth?: string }> = [];
    const fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(
      async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        const headers = init?.headers as Record<string, string> | undefined;
        llamadas.push({ url, method, body, auth: headers?.Authorization });

        if (url.endsWith('/api/v1/me/consents')) {
          return new Response(JSON.stringify({ consentType: 'BUS_LOCATION' }), {
            status: 201,
          });
        }
        if (url.endsWith('/api/v1/trips/start')) {
          return new Response(
            JSON.stringify({
              id: '77777777-7777-4777-8777-777777777777',
              status: 'EN_CURSO',
            }),
            { status: 201 },
          );
        }
        if (url.endsWith('/positions')) {
          return new Response(JSON.stringify({ accepted: true, duplicate: false }), {
            status: 201,
          });
        }
        if (url.endsWith('/end')) {
          return new Response(JSON.stringify({ status: 'FINALIZADO' }), { status: 200 });
        }
        return new Response(null, { status: 404 });
      },
    );

    const adaptador = new AdaptadorHttp({
      urlBase: 'http://localhost:3000/',
      token: 'token-ficticio',
      precisionMetros: 12,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await adaptador.conectar();
    await adaptador.enviarPosicion(eventoEjemplo);
    await adaptador.desconectar();

    expect(llamadas).toHaveLength(4);
    // Antes del primer viaje la cuenta acepta el consentimiento de ubicación.
    expect(llamadas[0]).toMatchObject({
      url: 'http://localhost:3000/api/v1/me/consents',
      method: 'POST',
      body: { consentType: 'BUS_LOCATION', version: '0.1.0-borrador' },
    });
    llamadas.shift();
    expect(llamadas[0]).toMatchObject({
      url: 'http://localhost:3000/api/v1/trips/start',
      method: 'POST',
      auth: 'Bearer token-ficticio',
      body: {
        busId: eventoEjemplo.busId,
        routeId: eventoEjemplo.rutaId,
      },
    });
    expect(llamadas[1].url).toBe(
      'http://localhost:3000/api/v1/trips/77777777-7777-4777-8777-777777777777/positions',
    );
    expect(llamadas[1].body).toMatchObject({
      lat: 7.152,
      lng: -73.1285,
      speedMps: 10,
      headingDeg: 135.2,
      accuracyMeters: 12,
      recordedAt: '2026-11-25T23:00:00.000Z',
      source: 'PHONE',
    });
    expect((llamadas[1].body as { clientPointId: string }).clientPointId).toMatch(
      /^[0-9a-f-]{36}$/,
    );
    expect(llamadas[2]).toMatchObject({
      url: 'http://localhost:3000/api/v1/trips/77777777-7777-4777-8777-777777777777/end',
      method: 'POST',
      body: { status: 'FINALIZADO' },
    });
  });

  test('AdaptadorHttp lanza error cuando el backend responde 401 sin forma de refrescar', async () => {
    const fetchMock = jest.fn(async () => new Response('No autorizado', { status: 401 }));
    const adaptador = new AdaptadorHttp({
      urlBase: 'http://localhost:3000',
      token: 'token-invalido',
      tripIdFijo: '77777777-7777-4777-8777-777777777777',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await expect(adaptador.enviarPosicion(eventoEjemplo)).rejects.toThrow('Error HTTP 401');
  });

  test('AdaptadorWebSocket conecta con Authorization, envía trama bus.position con clientPointId único y cierra', async () => {
    const enviados: string[] = [];
    let cerrado = false;
    let urlRecibida = '';
    let headersRecibidos: Record<string, string> = {};

    const socketFalso: SocketMinimo = {
      readyState: 0,
      send(data: string, cb?: (err?: Error) => void) {
        enviados.push(data);
        cb?.();
      },
      close() {
        cerrado = true;
      },
      once(evento: string, listener: (...args: unknown[]) => void) {
        if (evento === 'open') {
          (socketFalso as { readyState: number }).readyState = 1;
          listener();
        }
      },
    };

    const adaptador = new AdaptadorWebSocket({
      wsUrl: 'ws://localhost:3000/ws',
      token: 'token-ws-ficticio',
      tripIdFijo: '77777777-7777-4777-8777-777777777777',
      crearSocket: (url, headers) => {
        urlRecibida = url;
        headersRecibidos = headers;
        return socketFalso;
      },
    });

    await adaptador.conectar();
    await adaptador.enviarPosicion(eventoEjemplo);
    await adaptador.enviarPosicion(eventoEjemplo);
    await adaptador.desconectar();

    expect(urlRecibida).toBe('ws://localhost:3000/ws');
    expect(headersRecibidos.Authorization).toBe('Bearer token-ws-ficticio');
    expect(enviados).toHaveLength(2);

    const msg1 = JSON.parse(enviados[0]) as { type: string; data: Record<string, unknown> };
    const msg2 = JSON.parse(enviados[1]) as { type: string; data: Record<string, unknown> };
    expect(msg1.type).toBe('bus.position');
    expect(msg1.data).toMatchObject({
      tripId: '77777777-7777-4777-8777-777777777777',
      lat: 7.152,
      lng: -73.1285,
      speedMps: 10,
      headingDeg: 135.2,
      accuracyMeters: 10,
      recordedAt: '2026-11-25T23:00:00.000Z',
      source: 'PHONE',
    });
    expect(msg1.data.clientPointId).not.toBe(msg2.data.clientPointId);
    expect(cerrado).toBe(true);
  });
});
