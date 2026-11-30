import { randomUUID } from 'node:crypto';
import { EventoPosicion } from '../tipos';

export interface PuntoPosicionContrato {
  clientPointId: string;
  lat: number;
  lng: number;
  speedMps: number;
  headingDeg: number;
  accuracyMeters: number;
  recordedAt: string;
  source: 'PHONE' | 'GPS_DEVICE';
}

export interface MensajePosicionWsContrato {
  type: 'bus.position';
  data: PuntoPosicionContrato & {
    tripId: string;
  };
}

export interface OpcionesClienteSesionBackend {
  urlBase: string;
  email?: string;
  password?: string;
  accessToken?: string;
  refreshToken?: string;
  tripIdFijo?: string;
  margenRefrescoSegundos?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  alRefrescarToken?: (nuevoAccessToken: string) => Promise<void> | void;
  ahoraMs?: () => number;
  /**
   * Versión del consentimiento BUS_LOCATION que la cuenta ficticia acepta antes
   * de iniciar su primer viaje (el backend exige que esté vigente). Debe
   * coincidir con BUS_LOCATION_CONSENT_VERSION del backend o, si está vacía,
   * con PRIVACY_POLICY_VERSION. La app real del Bus la acepta tras mostrar la
   * autorización al conductor; el simulador lo hace por sus cuentas inventadas.
   */
  versionConsentimientoUbicacion?: string;
}

export const VERSION_CONSENTIMIENTO_POR_DEFECTO = '0.1.0-borrador';

interface RespuestaAuth {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
}

interface RespuestaTrip {
  id?: string;
  tripId?: string;
}

function leerExpiracionJwtMs(token: string): number | null {
  const partes = token.split('.');
  if (partes.length !== 3) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8')) as {
      exp?: unknown;
    };
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
  } catch {
    return null;
  }
  return null;
}

export function construirPuntoPosicionContrato(
  evento: EventoPosicion,
  precisionMetros = 10,
): PuntoPosicionContrato {
  return {
    clientPointId: randomUUID(),
    lat: evento.posicion.lat,
    lng: evento.posicion.lng,
    speedMps: Number((evento.velocidadKmh / 3.6).toFixed(2)),
    headingDeg: Number(evento.rumboGrados.toFixed(2)),
    accuracyMeters: precisionMetros,
    recordedAt: evento.timestamp,
    source: 'PHONE',
  };
}

/**
 * Gestiona autenticación de cuenta BUS (/auth/login, /auth/refresh) y ciclo de vida de viajes
 * (/trips/start, /trips/:tripId/end) conforme a 02_Documentacion/API.md.
 */
export class ClienteSesionBackend {
  private readonly urlBase: string;
  private readonly email?: string;
  private readonly password?: string;
  private readonly tripIdFijo?: string;
  private readonly margenRefrescoMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly ahoraMs: () => number;
  private alRefrescarToken?: (nuevoAccessToken: string) => Promise<void> | void;

  private accessToken: string | null;
  private refreshToken: string | null;
  private expiraEnMs: number | null;
  private promesaRefresco: Promise<string> | null = null;
  private readonly viajesPorBus = new Map<string, string>();
  private readonly viajesIniciados = new Set<string>();
  private readonly versionConsentimiento: string;
  private consentimientoAceptado: Promise<void> | null = null;

  constructor(opciones: OpcionesClienteSesionBackend) {
    this.versionConsentimiento =
      opciones.versionConsentimientoUbicacion?.trim() ||
      process.env.SIMULADOR_VERSION_CONSENTIMIENTO?.trim() ||
      VERSION_CONSENTIMIENTO_POR_DEFECTO;
    this.urlBase = opciones.urlBase.replace(/\/+$/, '');
    this.email = opciones.email?.trim() || undefined;
    this.password = opciones.password || undefined;
    this.tripIdFijo = opciones.tripIdFijo?.trim() || undefined;
    this.margenRefrescoMs = (opciones.margenRefrescoSegundos ?? 30) * 1000;
    this.timeoutMs = opciones.timeoutMs ?? 5000;
    this.fetchImpl = opciones.fetchImpl ?? fetch;
    this.alRefrescarToken = opciones.alRefrescarToken;
    this.ahoraMs = opciones.ahoraMs ?? (() => Date.now());

    this.accessToken = opciones.accessToken?.trim() || null;
    this.refreshToken = opciones.refreshToken?.trim() || null;
    this.expiraEnMs = this.accessToken ? leerExpiracionJwtMs(this.accessToken) : null;
  }

  public establecerAlRefrescarToken(
    cb: (nuevoAccessToken: string) => Promise<void> | void,
  ): void {
    this.alRefrescarToken = cb;
  }

  public obtenerAccessTokenActual(): string | null {
    return this.accessToken;
  }

  public obtenerRefreshTokenActual(): string | null {
    return this.refreshToken;
  }

  public obtenerViajeActivo(busId: string): string | null {
    return this.tripIdFijo ?? this.viajesPorBus.get(busId) ?? null;
  }

  private actualizarTokens(datos: RespuestaAuth): string {
    if (!datos.accessToken || typeof datos.accessToken !== 'string') {
      throw new Error('La respuesta de autenticación no incluyó accessToken.');
    }
    this.accessToken = datos.accessToken;
    if (typeof datos.refreshToken === 'string' && datos.refreshToken.length > 0) {
      this.refreshToken = datos.refreshToken;
    }
    if (typeof datos.expiresIn === 'number' && Number.isFinite(datos.expiresIn)) {
      this.expiraEnMs = this.ahoraMs() + datos.expiresIn * 1000;
    } else {
      this.expiraEnMs = leerExpiracionJwtMs(datos.accessToken);
    }
    return this.accessToken;
  }

  private async postJsonPublico<T>(ruta: string, cuerpo: unknown): Promise<T> {
    const url = `${this.urlBase}${ruta}`;
    const respuesta = await this.fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      throw new Error(
        `Error HTTP ${respuesta.status} en ${ruta}${detalle ? `: ${detalle}` : ''}`,
      );
    }

    return (await respuesta.json()) as T;
  }

  public async login(): Promise<string> {
    if (!this.email || !this.password) {
      throw new Error(
        'Se requiere email y contraseña (o un accessToken) para autenticar el perfil BUS.',
      );
    }

    const datos = await this.postJsonPublico<RespuestaAuth>('/api/v1/auth/login', {
      email: this.email,
      password: this.password,
    });
    return this.actualizarTokens(datos);
  }

  public async refrescarToken(): Promise<string> {
    if (this.promesaRefresco) {
      return this.promesaRefresco;
    }

    if (!this.refreshToken) {
      if (this.email && this.password) {
        this.promesaRefresco = this.login().finally(() => {
          this.promesaRefresco = null;
        });
        return this.promesaRefresco;
      }
      throw new Error('No hay refreshToken ni credenciales para renovar el token de acceso.');
    }

    this.promesaRefresco = (async () => {
      try {
        const datos = await this.postJsonPublico<RespuestaAuth>('/api/v1/auth/refresh', {
          refreshToken: this.refreshToken,
        });
        const nuevoToken = this.actualizarTokens(datos);
        if (this.alRefrescarToken) {
          await this.alRefrescarToken(nuevoToken);
        }
        return nuevoToken;
      } finally {
        this.promesaRefresco = null;
      }
    })();

    return this.promesaRefresco;
  }

  public async iniciarSesionSiHaceFalta(): Promise<string | null> {
    if (!this.accessToken && this.email && this.password) {
      return this.login();
    }
    if (this.accessToken) {
      return this.asegurarTokenVigente();
    }
    return null;
  }

  public async asegurarTokenVigente(): Promise<string | null> {
    if (!this.accessToken) {
      if (this.email && this.password) {
        return this.login();
      }
      return null;
    }

    if (
      this.expiraEnMs !== null &&
      this.ahoraMs() >= this.expiraEnMs - this.margenRefrescoMs
    ) {
      if (this.refreshToken || (this.email && this.password)) {
        return this.refrescarToken();
      }
    }

    return this.accessToken;
  }

  public async solicitudAutenticada(
    ruta: string,
    opciones: { method?: string; body?: unknown } = {},
  ): Promise<Response> {
    const ejecutar = async (token: string | null): Promise<Response> => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      return this.fetchImpl(`${this.urlBase}${ruta}`, {
        method: opciones.method ?? 'POST',
        headers,
        body: opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    };

    let token = await this.asegurarTokenVigente();
    let respuesta = await ejecutar(token);

    if (respuesta.status === 401 && (this.refreshToken || (this.email && this.password))) {
      token = await this.refrescarToken();
      respuesta = await ejecutar(token);
    }

    return respuesta;
  }

  /**
   * Acepta una sola vez por sesión el consentimiento BUS_LOCATION
   * (POST /api/v1/me/consents), requisito del backend para iniciar viajes.
   */
  public async asegurarConsentimientoUbicacion(): Promise<void> {
    this.consentimientoAceptado ??= (async () => {
      const respuesta = await this.solicitudAutenticada('/api/v1/me/consents', {
        method: 'POST',
        body: { consentType: 'BUS_LOCATION', version: this.versionConsentimiento },
      });
      if (!respuesta.ok) {
        const detalle = await respuesta.text().catch(() => '');
        throw new Error(
          `Error HTTP ${respuesta.status} al aceptar el consentimiento BUS_LOCATION${detalle ? `: ${detalle}` : ''}`,
        );
      }
    })().catch((error: unknown) => {
      this.consentimientoAceptado = null;
      throw error;
    });
    return this.consentimientoAceptado;
  }

  public async obtenerOIniciarViaje(busId: string, routeId: string): Promise<string> {
    if (this.tripIdFijo) {
      return this.tripIdFijo;
    }

    const existente = this.viajesPorBus.get(busId);
    if (existente) {
      return existente;
    }

    await this.asegurarConsentimientoUbicacion();

    const respuesta = await this.solicitudAutenticada('/api/v1/trips/start', {
      method: 'POST',
      body: { busId, routeId },
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      throw new Error(
        `Error HTTP ${respuesta.status} al iniciar viaje para bus ${busId}${detalle ? `: ${detalle}` : ''}`,
      );
    }

    const datos = (await respuesta.json()) as RespuestaTrip;
    const tripId = datos.id ?? datos.tripId;
    if (!tripId || typeof tripId !== 'string') {
      throw new Error(`La respuesta de /api/v1/trips/start no devolvió el id del viaje.`);
    }

    this.viajesPorBus.set(busId, tripId);
    this.viajesIniciados.add(tripId);
    return tripId;
  }

  public async finalizarViajesIniciados(
    status: 'FINALIZADO' | 'CANCELADO' = 'FINALIZADO',
  ): Promise<void> {
    const ids = Array.from(this.viajesIniciados);
    for (const tripId of ids) {
      const respuesta = await this.solicitudAutenticada(`/api/v1/trips/${tripId}/end`, {
        method: 'POST',
        body: { status },
      });

      if (!respuesta.ok && respuesta.status !== 409) {
        const detalle = await respuesta.text().catch(() => '');
        throw new Error(
          `Error HTTP ${respuesta.status} al finalizar viaje ${tripId}${detalle ? `: ${detalle}` : ''}`,
        );
      }

      this.viajesIniciados.delete(tripId);
    }
    this.viajesPorBus.clear();
  }
}
