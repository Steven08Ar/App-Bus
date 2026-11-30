import { randomBytes } from 'node:crypto';
import { AdaptadorHttp } from '../adaptadores/http';
import { ClienteSesionBackend } from '../adaptadores/sesionBackend';
import { AdaptadorTransporte } from '../adaptadores/tipos';
import { AdaptadorWebSocket } from '../adaptadores/websocket';
import { cargarDatosDesdeCarpeta } from '../cargadorDatos';
import { construirSegmentos, proyectarParadaEnRuta } from '../geometria';
import { SimuladorBuses } from '../simulador';
import { BusConfig, EventoPosicion, Ruta } from '../tipos';

const COLORES_RUTA_DEFECTO = ['#0F766E', '#1D4ED8', '#B45309', '#7C3AED'] as const;
const VELOCIDAD_REFERENCIA_ETA_MPS = 30 / 3.6;

interface PaginaRespuesta<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

interface ParadaApi {
  id: string;
  code: string;
  name: string;
}

interface RutaApi {
  id: string;
  code: string;
  name: string;
}

interface UsuarioApi {
  id: string;
  email: string;
  name: string;
  role: 'USUARIO' | 'BUS' | 'ADMIN';
}

interface BusApi {
  id: string;
  code: string;
  plate: string;
  assignedOperatorUserId?: string | null;
}

export interface CredencialBusGenerada {
  busIdBackend: string;
  busCode: string;
  plate: string;
  routeIdBackend: string;
  userIdBackend: string;
  email: string;
  passwordGenerada: string | null;
  creadoAhora: boolean;
}

export interface ConteoSiembra {
  creados: number;
  existentes: number;
}

export interface ResultadoSiembra {
  paradas: ConteoSiembra;
  rutas: ConteoSiembra;
  secuenciasActualizadas: number;
  usuariosBus: ConteoSiembra;
  buses: ConteoSiembra;
  credencialesBus: CredencialBusGenerada[];
  rutasMapeadas: Map<string, Ruta>;
  busesMapeados: BusConfig[];
}

export interface OpcionesSiembra {
  urlBase: string;
  emailAdmin: string;
  passwordAdmin: string;
  rutaDatos: string;
  fetchImpl?: typeof fetch;
}

export interface OpcionesSimulacionPostSiembra {
  urlBase: string;
  wsUrl: string;
  modo: 'ws' | 'http';
  intervaloMs: number;
  pasosMaximos?: number | null;
  tamanoLote?: number;
  precisionMetros?: number;
  velocidadGlobalKmh?: number | null;
  /**
   * Clave de las cuentas BUS que ya existían (creadas en una siembra anterior o
   * restablecidas por un administrador). Sin ella, solo se simulan las cuentas
   * creadas en esta misma ejecución.
   */
  claveBusExistente?: string;
  fetchImpl?: typeof fetch;
  alOcurrirErrorEnvio?: (error: unknown, evento: EventoPosicion) => void;
  registrarControlador?: (simulador: SimuladorBuses) => void;
}

class AdaptadorMultiplexorPorBus implements AdaptadorTransporte {
  public readonly nombre: string;
  private readonly adaptadoresPorBus: ReadonlyMap<string, AdaptadorTransporte>;

  constructor(nombre: string, adaptadoresPorBus: ReadonlyMap<string, AdaptadorTransporte>) {
    this.nombre = nombre;
    this.adaptadoresPorBus = adaptadoresPorBus;
  }

  async conectar(): Promise<void> {
    for (const adaptador of this.adaptadoresPorBus.values()) {
      await adaptador.conectar();
    }
  }

  async enviarPosicion(evento: EventoPosicion): Promise<void> {
    const adaptador = this.adaptadoresPorBus.get(evento.busId);
    if (!adaptador) {
      throw new Error(`No hay adaptador configurado para el bus ${evento.placa} (${evento.busId}).`);
    }
    await adaptador.enviarPosicion(evento);
  }

  async desconectar(): Promise<void> {
    let primerError: unknown = null;
    for (const adaptador of this.adaptadoresPorBus.values()) {
      try {
        await adaptador.desconectar();
      } catch (error) {
        primerError ??= error;
      }
    }
    if (primerError) {
      throw primerError;
    }
  }
}

function generarContrasenaAleatoria(): string {
  // Mínimo 16+ caracteres variados, válida para DTOs de 8..128 caracteres.
  return `${randomBytes(12).toString('base64url')}!9Aa`;
}

function construirCorreoBus(placa: string): string {
  const normalizada = placa.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
  return `bus-${normalizada}@ejemplo.invalid`;
}

function construirCodigoParada(rutaCodigo: string, orden: number): string {
  return `P-${rutaCodigo}-${String(orden).padStart(2, '0')}`;
}

async function leerErrorHttp(respuesta: Response): Promise<string> {
  const detalle = await respuesta.text().catch(() => '');
  return detalle ? `: ${detalle}` : '';
}

async function listarTodasLasPaginas<T>(
  sesion: ClienteSesionBackend,
  rutaBase: string,
): Promise<T[]> {
  const acumulados: T[] = [];
  let pagina = 1;
  const limite = 100;

  while (true) {
    const separador = rutaBase.includes('?') ? '&' : '?';
    const url = `${rutaBase}${separador}page=${pagina}&limit=${limite}`;
    const respuesta = await sesion.solicitudAutenticada(url, { method: 'GET' });
    if (!respuesta.ok) {
      throw new Error(
        `Error HTTP ${respuesta.status} al consultar ${url}${await leerErrorHttp(respuesta)}`,
      );
    }
    const cuerpo = (await respuesta.json()) as PaginaRespuesta<T>;
    acumulados.push(...cuerpo.items);

    if (acumulados.length >= cuerpo.total || cuerpo.items.length < limite) {
      break;
    }
    pagina += 1;
  }

  return acumulados;
}

async function crearRecurso<T>(
  sesion: ClienteSesionBackend,
  ruta: string,
  metodo: 'POST' | 'PUT',
  cuerpo: unknown,
): Promise<T> {
  const respuesta = await sesion.solicitudAutenticada(ruta, {
    method: metodo,
    body: cuerpo,
  });
  if (!respuesta.ok) {
    throw new Error(
      `Error HTTP ${respuesta.status} en ${metodo} ${ruta}${await leerErrorHttp(respuesta)}`,
    );
  }
  return (await respuesta.json()) as T;
}

/**
 * Siembra de forma idempotente paradas, rutas, secuencia de paradas, cuentas BUS y buses
 * desde simulador/datos/ usando exclusivamente el API REST como ADMIN.
 */
export async function sembrarDatosEnBackend(opciones: OpcionesSiembra): Promise<ResultadoSiembra> {
  const datos = cargarDatosDesdeCarpeta(opciones.rutaDatos);
  const sesionAdmin = new ClienteSesionBackend({
    urlBase: opciones.urlBase,
    email: opciones.emailAdmin,
    password: opciones.passwordAdmin,
    fetchImpl: opciones.fetchImpl,
  });

  await sesionAdmin.login();

  // 1. Paradas (/api/v1/admin/stops)
  const paradasExistentes = await listarTodasLasPaginas<ParadaApi>(
    sesionAdmin,
    '/api/v1/admin/stops',
  );
  const paradasPorCodigo = new Map<string, ParadaApi>();
  for (const p of paradasExistentes) {
    paradasPorCodigo.set(p.code.toUpperCase(), p);
  }

  const mapaParadaLocalABackend = new Map<string, string>();
  const conteoParadas: ConteoSiembra = { creados: 0, existentes: 0 };

  for (const ruta of datos.rutas.values()) {
    for (const parada of ruta.paradas) {
      const code = construirCodigoParada(ruta.codigo, parada.orden);
      const existente = paradasPorCodigo.get(code.toUpperCase());
      if (existente) {
        mapaParadaLocalABackend.set(parada.id, existente.id);
        conteoParadas.existentes += 1;
      } else {
        const creada = await crearRecurso<ParadaApi>(
          sesionAdmin,
          '/api/v1/admin/stops',
          'POST',
          {
            code,
            name: parada.nombre,
            addressHint: `Parada ficticia de prueba (${ruta.codigo})`,
            location: {
              lat: parada.coordenada.lat,
              lng: parada.coordenada.lng,
            },
            isActive: true,
          },
        );
        paradasPorCodigo.set(code.toUpperCase(), creada);
        mapaParadaLocalABackend.set(parada.id, creada.id);
        conteoParadas.creados += 1;
      }
    }
  }

  // 2. Rutas (/api/v1/admin/routes) y secuencia de paradas (PUT /api/v1/admin/routes/:routeId/stops)
  const rutasExistentes = await listarTodasLasPaginas<RutaApi>(
    sesionAdmin,
    '/api/v1/admin/routes',
  );
  const rutasPorCodigo = new Map<string, RutaApi>();
  for (const r of rutasExistentes) {
    rutasPorCodigo.set(r.code.toUpperCase(), r);
  }

  const mapaRutaLocalABackend = new Map<string, string>();
  const rutasMapeadas = new Map<string, Ruta>();
  const conteoRutas: ConteoSiembra = { creados: 0, existentes: 0 };
  let secuenciasActualizadas = 0;
  let indiceColor = 0;

  for (const ruta of datos.rutas.values()) {
    const colorHex = COLORES_RUTA_DEFECTO[indiceColor % COLORES_RUTA_DEFECTO.length];
    indiceColor += 1;

    let rutaBackend = rutasPorCodigo.get(ruta.codigo.toUpperCase());
    if (rutaBackend) {
      conteoRutas.existentes += 1;
    } else {
      rutaBackend = await crearRecurso<RutaApi>(
        sesionAdmin,
        '/api/v1/admin/routes',
        'POST',
        {
          code: ruta.codigo,
          name: ruta.nombre,
          description: ruta.descripcion || 'Ruta ficticia de prueba',
          colorHex,
          geometry: {
            type: 'LineString',
            coordinates: ruta.coordenadas.map((c) => [c.lng, c.lat]),
          },
          isActive: true,
        },
      );
      rutasPorCodigo.set(ruta.codigo.toUpperCase(), rutaBackend);
      conteoRutas.creados += 1;
    }

    mapaRutaLocalABackend.set(ruta.id, rutaBackend.id);

    const segmentos = construirSegmentos(ruta.coordenadas);
    let offsetAnterior = 0;
    const stopsPayload = ruta.paradas.map((parada, idx) => {
      const stopId = mapaParadaLocalABackend.get(parada.id);
      if (!stopId) {
        throw new Error(`Falta mapeo de parada local ${parada.id}.`);
      }
      const distMetros = proyectarParadaEnRuta(parada.coordenada, segmentos);
      const offsetCalculado = Math.max(
        offsetAnterior,
        Math.round(distMetros / VELOCIDAD_REFERENCIA_ETA_MPS),
      );
      offsetAnterior = offsetCalculado;

      return {
        stopId,
        sequence: idx + 1,
        estimatedOffsetSeconds: idx === 0 ? 0 : offsetCalculado,
      };
    });

    await crearRecurso<unknown>(
      sesionAdmin,
      `/api/v1/admin/routes/${encodeURIComponent(rutaBackend.id)}/stops`,
      'PUT',
      { stops: stopsPayload },
    );
    secuenciasActualizadas += 1;

    rutasMapeadas.set(rutaBackend.id, {
      ...ruta,
      id: rutaBackend.id,
      paradas: ruta.paradas.map((p) => ({
        ...p,
        id: mapaParadaLocalABackend.get(p.id) ?? p.id,
        rutaId: rutaBackend.id,
      })),
    });
  }

  // 3. Cuentas BUS (/api/v1/admin/users)
  const usuariosExistentes = await listarTodasLasPaginas<UsuarioApi>(
    sesionAdmin,
    '/api/v1/admin/users?role=BUS',
  );
  const usuariosPorEmail = new Map<string, UsuarioApi>();
  for (const u of usuariosExistentes) {
    usuariosPorEmail.set(u.email.toLowerCase(), u);
  }

  const conteoUsuarios: ConteoSiembra = { creados: 0, existentes: 0 };
  const operadorPorPlaca = new Map<
    string,
    { user: UsuarioApi; passwordGenerada: string | null; creadoAhora: boolean }
  >();

  for (const bus of datos.buses) {
    const email = construirCorreoBus(bus.placa);
    const existente = usuariosPorEmail.get(email);
    if (existente) {
      conteoUsuarios.existentes += 1;
      operadorPorPlaca.set(bus.placa.toUpperCase(), {
        user: existente,
        passwordGenerada: null,
        creadoAhora: false,
      });
    } else {
      const passwordGenerada = generarContrasenaAleatoria();
      const creado = await crearRecurso<UsuarioApi>(
        sesionAdmin,
        '/api/v1/admin/users',
        'POST',
        {
          name: bus.etiqueta,
          email,
          password: passwordGenerada,
          role: 'BUS',
          isActive: true,
        },
      );
      usuariosPorEmail.set(email, creado);
      conteoUsuarios.creados += 1;
      operadorPorPlaca.set(bus.placa.toUpperCase(), {
        user: creado,
        passwordGenerada,
        creadoAhora: true,
      });
    }
  }

  // 4. Buses (/api/v1/admin/buses)
  const busesExistentes = await listarTodasLasPaginas<BusApi>(
    sesionAdmin,
    '/api/v1/admin/buses',
  );
  const busesPorPlaca = new Map<string, BusApi>();
  const busesPorCodigo = new Map<string, BusApi>();
  for (const b of busesExistentes) {
    busesPorPlaca.set(b.plate.toUpperCase(), b);
    busesPorCodigo.set(b.code.toUpperCase(), b);
  }

  const conteoBuses: ConteoSiembra = { creados: 0, existentes: 0 };
  const credencialesBus: CredencialBusGenerada[] = [];
  const busesMapeados: BusConfig[] = [];

  for (let i = 0; i < datos.buses.length; i += 1) {
    const bus = datos.buses[i];
    const plate = bus.placa.toUpperCase();
    const code = `BUS-${String(i + 1).padStart(2, '0')}`;
    const operadorInfo = operadorPorPlaca.get(plate);
    const routeIdBackend = mapaRutaLocalABackend.get(bus.rutaId);

    if (!operadorInfo || !routeIdBackend) {
      throw new Error(`Falta operador o ruta mapeada para el bus ${plate}.`);
    }

    let busBackend = busesPorPlaca.get(plate) ?? busesPorCodigo.get(code);
    if (busBackend) {
      conteoBuses.existentes += 1;
    } else {
      busBackend = await crearRecurso<BusApi>(
        sesionAdmin,
        '/api/v1/admin/buses',
        'POST',
        {
          code,
          plate,
          capacity: bus.capacidad,
          assignedOperatorUserId: operadorInfo.user.id,
          isActive: true,
        },
      );
      busesPorPlaca.set(plate, busBackend);
      busesPorCodigo.set(code, busBackend);
      conteoBuses.creados += 1;
    }

    credencialesBus.push({
      busIdBackend: busBackend.id,
      busCode: busBackend.code,
      plate: busBackend.plate,
      routeIdBackend,
      userIdBackend: operadorInfo.user.id,
      email: operadorInfo.user.email,
      passwordGenerada: operadorInfo.passwordGenerada,
      creadoAhora: operadorInfo.creadoAhora,
    });

    busesMapeados.push({
      ...bus,
      id: busBackend.id,
      rutaId: routeIdBackend,
    });
  }

  return {
    paradas: conteoParadas,
    rutas: conteoRutas,
    secuenciasActualizadas,
    usuariosBus: conteoUsuarios,
    buses: conteoBuses,
    credencialesBus,
    rutasMapeadas,
    busesMapeados,
  };
}

/**
 * Arranca la simulación usando los IDs reales del backend y las cuentas BUS recién creadas.
 */
export async function ejecutarSimulacionPostSiembra(
  resultado: ResultadoSiembra,
  opciones: OpcionesSimulacionPostSiembra,
): Promise<number> {
  const credencialesPorBus = new Map<string, CredencialBusGenerada>();
  const clavePorBus = new Map<string, string>();
  for (const cred of resultado.credencialesBus) {
    const clave = cred.passwordGenerada ?? opciones.claveBusExistente;
    if (clave) {
      credencialesPorBus.set(cred.busIdBackend, cred);
      clavePorBus.set(cred.busIdBackend, clave);
    }
  }

  const busesSimulables = resultado.busesMapeados.filter((bus) =>
    credencialesPorBus.has(bus.id),
  );

  if (busesSimulables.length === 0) {
    throw new Error(
      'No hay cuentas BUS con contraseña disponible para --simular. Las contraseñas generadas en corridas previas no se guardan: restablécelas como administrador y pásalas con --clave-bus.',
    );
  }

  const adaptadoresPorBus = new Map<string, AdaptadorTransporte>();
  for (const bus of busesSimulables) {
    const cred = credencialesPorBus.get(bus.id)!;
    const sesion = new ClienteSesionBackend({
      urlBase: opciones.urlBase,
      email: cred.email,
      password: clavePorBus.get(bus.id)!,
      fetchImpl: opciones.fetchImpl,
    });

    const adaptador: AdaptadorTransporte =
      opciones.modo === 'http'
        ? new AdaptadorHttp({
            urlBase: opciones.urlBase,
            tamanoLote: opciones.tamanoLote ?? 1,
            precisionMetros: opciones.precisionMetros ?? 10,
            sesion,
          })
        : new AdaptadorWebSocket({
            wsUrl: opciones.wsUrl,
            precisionMetros: opciones.precisionMetros ?? 10,
            sesion,
          });

    adaptadoresPorBus.set(bus.id, adaptador);
  }

  const simulador = new SimuladorBuses({
    buses: busesSimulables,
    rutas: resultado.rutasMapeadas,
    adaptador: new AdaptadorMultiplexorPorBus(opciones.modo, adaptadoresPorBus),
    intervaloMs: opciones.intervaloMs,
    velocidadGlobalKmh: opciones.velocidadGlobalKmh,
    alOcurrirErrorEnvio: opciones.alOcurrirErrorEnvio,
  });

  opciones.registrarControlador?.(simulador);
  return simulador.iniciar(opciones.pasosMaximos ?? null);
}
