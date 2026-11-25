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
  velocidadKmh: 32,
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
    expect(lineas[1]).toContain('EN RUTA 32.0 km/h');
    expect(lineas[2]).toContain('EN PARADA (Terminal Prueba Norte)');
  });

  test('AdaptadorHttp envía POST con URL resuelta, Bearer token y payload configurable', async () => {
    const fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(async () => {
      return new Response(null, { status: 202 });
    });

    const adaptador = new AdaptadorHttp({
      urlBase: 'http://localhost:3000/',
      endpointPosicion: '/api/v1/buses/{busId}/posicion',
      metodo: 'POST',
      token: 'token-ficticio',
      fetchImpl: fetchMock as unknown as typeof fetch,
      construirCuerpo: (evento) => ({
        lat: evento.posicion.lat,
        lng: evento.posicion.lng,
        timestamp: evento.timestamp,
      }),
    });

    await adaptador.conectar();
    await adaptador.enviarPosicion(eventoEjemplo);
    await adaptador.desconectar();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, opciones] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/v1/buses/00000000-0000-4000-8000-000000000201/posicion');
    expect(opciones?.method).toBe('POST');
    expect(opciones?.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: 'Bearer token-ficticio',
    });
    expect(JSON.parse(String(opciones?.body))).toEqual({
      lat: 7.152,
      lng: -73.1285,
      timestamp: '2026-11-25T23:00:00.000Z',
    });
  });

  test('AdaptadorHttp lanza error cuando el backend responde estado no exitoso', async () => {
    const fetchMock = jest.fn(async () => new Response('No autorizado', { status: 401 }));
    const adaptador = new AdaptadorHttp({
      urlBase: 'http://localhost:3000',
      endpointPosicion: '/api/v1/buses/{busId}/posicion',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await expect(adaptador.enviarPosicion(eventoEjemplo)).rejects.toThrow('Error HTTP 401');
  });

  test('AdaptadorWebSocket conecta con Authorization, envía mensaje { type, data } y cierra', async () => {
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
      tipoMensaje: 'bus.posicion',
      crearSocket: (url, headers) => {
        urlRecibida = url;
        headersRecibidos = headers;
        return socketFalso;
      },
    });

    await adaptador.conectar();
    await adaptador.enviarPosicion(eventoEjemplo);
    await adaptador.desconectar();

    expect(urlRecibida).toBe('ws://localhost:3000/ws');
    expect(headersRecibidos.Authorization).toBe('Bearer token-ws-ficticio');
    expect(enviados).toHaveLength(1);
    expect(JSON.parse(enviados[0])).toEqual({
      type: 'bus.posicion',
      data: eventoEjemplo,
    });
    expect(cerrado).toBe(true);
  });
});
