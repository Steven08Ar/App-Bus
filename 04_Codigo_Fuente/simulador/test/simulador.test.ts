import * as path from 'node:path';
import { AdaptadorTransporte } from '../src/adaptadores/tipos';
import { cargarDatosDesdeCarpeta } from '../src/cargadorDatos';
import { construirSegmentos, distanciaMetros } from '../src/geometria';
import { RelojSistema, SimuladorBuses } from '../src/simulador';
import { BusConfig, EventoPosicion, Reloj, Ruta } from '../src/tipos';

class RelojSimulado implements Reloj {
  private tiempoMs: number;
  public esperasRegistradasMs: number[] = [];

  constructor(inicioMs: number = Date.UTC(2026, 10, 25, 12, 0, 0)) {
    this.tiempoMs = inicioMs;
  }

  ahoraMs(): number {
    return this.tiempoMs;
  }

  async esperar(ms: number): Promise<void> {
    this.esperasRegistradasMs.push(ms);
    this.tiempoMs += ms;
  }

  adelantar(ms: number): void {
    this.tiempoMs += ms;
  }
}

class AdaptadorMemoria implements AdaptadorTransporte {
  public readonly nombre = 'memoria';
  public conectado = false;
  public desconectado = false;
  public eventos: EventoPosicion[] = [];

  async conectar(): Promise<void> {
    this.conectado = true;
  }

  async enviarPosicion(evento: EventoPosicion): Promise<void> {
    this.eventos.push(evento);
  }

  async desconectar(): Promise<void> {
    this.desconectado = true;
  }
}

function crearRutaPrueba(): Ruta {
  // Segmento recto hacia el norte de aprox 1112 m por cada 0.01 grados de latitud
  return {
    id: '00000000-0000-4000-8000-000000000901',
    codigo: 'R-TEST-01',
    nombre: 'Ruta Prueba Lineal',
    descripcion: 'Ruta sintética para pruebas unitarias',
    coordenadas: [
      { lat: 7.1, lng: -73.12 },
      { lat: 7.101, lng: -73.12 }, // ~111.2 m
      { lat: 7.102, lng: -73.12 }, // ~222.4 m
    ],
    paradas: [
      {
        id: 'parada-1',
        rutaId: '00000000-0000-4000-8000-000000000901',
        orden: 1,
        nombre: 'Parada Inicio',
        coordenada: { lat: 7.1, lng: -73.12 },
        tiempoEsperaSegundos: 5,
      },
      {
        id: 'parada-2',
        rutaId: '00000000-0000-4000-8000-000000000901',
        orden: 2,
        nombre: 'Parada Media',
        coordenada: { lat: 7.101, lng: -73.12 },
        tiempoEsperaSegundos: 4,
      },
      {
        id: 'parada-3',
        rutaId: '00000000-0000-4000-8000-000000000901',
        orden: 3,
        nombre: 'Parada Final',
        coordenada: { lat: 7.102, lng: -73.12 },
        tiempoEsperaSegundos: 5,
      },
    ],
  };
}

function crearBusPrueba(velocidadKmh = 36): BusConfig {
  // 36 km/h = 10 m/s exactos
  return {
    id: '00000000-0000-4000-8000-000000000991',
    placa: 'TST-991',
    etiqueta: 'Bus Prueba',
    rutaId: '00000000-0000-4000-8000-000000000901',
    velocidadKmh,
    capacidad: 40,
    ficticio: true,
  };
}

describe('SimuladorBuses', () => {
  test('avanza entre paradas según velocidad, espera en la parada y reanuda la marcha', async () => {
    const ruta = crearRutaPrueba();
    const bus = crearBusPrueba(36); // 10 m/s
    const reloj = new RelojSimulado();
    const adaptador = new AdaptadorMemoria();

    const segmentos = construirSegmentos(ruta.coordenadas);
    const distHastaParada2 = segmentos[0].longitudMetros; // ~111.19 m

    const simulador = new SimuladorBuses({
      buses: [bus],
      rutas: new Map([[ruta.id, ruta]]),
      adaptador,
      intervaloMs: 1000,
      reloj,
    });

    // Paso 1: avanzar 5 segundos -> 50 metros recorridos, antes de parada-2
    reloj.adelantar(5000);
    const [e1] = await simulador.avanzar(5000);
    expect(e1.enParada).toBe(false);
    expect(e1.velocidadKmh).toBe(36);
    expect(distanciaMetros(ruta.coordenadas[0], e1.posicion)).toBeCloseTo(50, 0);

    // Paso 2: avanzar otros 7 segundos -> alcanza parada-2 (~11.12 s totales) con ~0.88 s ya consumidos de espera
    reloj.adelantar(7000);
    const [e2] = await simulador.avanzar(7000);
    expect(e2.enParada).toBe(true);
    expect(e2.paradaActualId).toBe('parada-2');
    expect(e2.paradaActualNombre).toBe('Parada Media');
    expect(e2.velocidadKmh).toBe(0);
    expect(distanciaMetros(ruta.coordenadas[0], e2.posicion)).toBeCloseTo(distHastaParada2, 0);

    // Paso 3: avanzar 2 segundos -> sigue esperando en parada-2 (total espera = 4s)
    reloj.adelantar(2000);
    const [e3] = await simulador.avanzar(2000);
    expect(e3.enParada).toBe(true);
    expect(e3.paradaActualId).toBe('parada-2');

    // Paso 4: avanzar 3 segundos -> completa los 4s de espera y retoma movimiento hacia parada-3
    reloj.adelantar(3000);
    const [e4] = await simulador.avanzar(3000);
    expect(e4.enParada).toBe(false);
    expect(e4.paradaActualId).toBeNull();
    expect(e4.velocidadKmh).toBe(36);
    expect(e4.posicion.lat).toBeGreaterThan(ruta.coordenadas[1].lat);
  });

  test('completa la vuelta sobre la ruta y reinicia el ciclo', async () => {
    const ruta = crearRutaPrueba();
    const bus = crearBusPrueba(360); // 100 m/s para completar rápido
    const reloj = new RelojSimulado();
    const adaptador = new AdaptadorMemoria();

    const simulador = new SimuladorBuses({
      buses: [bus],
      rutas: new Map([[ruta.id, ruta]]),
      adaptador,
      intervaloMs: 1000,
      reloj,
    });

    // Suficiente tiempo para cruzar parada 2 (4s espera) + parada 3 (5s espera) + cierre de vuelta (~2.22s viaje)
    await simulador.avanzar(12_000);
    const [estado] = simulador.obtenerEstados();
    expect(estado.vueltasCompletadas).toBeGreaterThanOrEqual(1);
  });

  test('bucle iniciar() usa reloj simulado, emite N pasos y cierra adaptador', async () => {
    const ruta = crearRutaPrueba();
    const bus = crearBusPrueba(36);
    const reloj = new RelojSimulado(Date.UTC(2026, 10, 25, 18, 0, 0));
    const adaptador = new AdaptadorMemoria();

    const simulador = new SimuladorBuses({
      buses: [bus],
      rutas: new Map([[ruta.id, ruta]]),
      adaptador,
      intervaloMs: 2000,
      reloj,
    });

    const pasos = await simulador.iniciar(4);

    expect(pasos).toBe(4);
    expect(adaptador.conectado).toBe(true);
    expect(adaptador.desconectado).toBe(true);
    expect(adaptador.eventos).toHaveLength(4);
    expect(reloj.esperasRegistradasMs).toEqual([2000, 2000, 2000]);
    expect(adaptador.eventos[0].timestamp).toBe('2026-11-25T18:00:00.000Z');
    expect(adaptador.eventos[1].timestamp).toBe('2026-11-25T18:00:02.000Z');
    expect(adaptador.eventos[3].timestamp).toBe('2026-11-25T18:00:06.000Z');
    expect(adaptador.eventos[3].posicion.lat).toBeGreaterThan(adaptador.eventos[0].posicion.lat);
  });

  test('bucle iniciar() funciona con jest.useFakeTimers y RelojSistema', async () => {
    jest.useFakeTimers();
    try {
      const ruta = crearRutaPrueba();
      const bus = crearBusPrueba(36);
      const adaptador = new AdaptadorMemoria();
      const simulador = new SimuladorBuses({
        buses: [bus],
        rutas: new Map([[ruta.id, ruta]]),
        adaptador,
        intervaloMs: 1000,
        reloj: new RelojSistema(),
      });

      const promesa = simulador.iniciar(3);
      await jest.advanceTimersByTimeAsync(1000);
      await jest.advanceTimersByTimeAsync(1000);
      const pasos = await promesa;

      expect(pasos).toBe(3);
      expect(adaptador.eventos).toHaveLength(3);
      expect(adaptador.desconectado).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  test('carga los datos ficticios de datos/ y simula 3 y N buses sin errores', async () => {
    const directorioDatos = path.resolve(__dirname, '../datos');
    const datos3 = cargarDatosDesdeCarpeta(directorioDatos, 3);

    expect(datos3.rutas.size).toBe(3);
    expect(datos3.buses).toHaveLength(3);
    for (const ruta of datos3.rutas.values()) {
      expect(ruta.paradas.length).toBeGreaterThanOrEqual(6);
      expect(ruta.paradas.length).toBeLessThanOrEqual(10);
      for (const coord of ruta.coordenadas) {
        // Área metropolitana de Bucaramanga aproximada
        expect(coord.lat).toBeGreaterThan(6.95);
        expect(coord.lat).toBeLessThan(7.2);
        expect(coord.lng).toBeGreaterThan(-73.25);
        expect(coord.lng).toBeLessThan(-73.0);
      }
    }
    expect(datos3.buses.map((b) => b.placa)).toEqual(['TST-001', 'TST-002', 'TST-003']);

    const datos5 = cargarDatosDesdeCarpeta(directorioDatos, 5);
    expect(datos5.buses).toHaveLength(5);

    const adaptador = new AdaptadorMemoria();
    const reloj = new RelojSimulado();
    const simulador = new SimuladorBuses({
      buses: datos5.buses,
      rutas: datos5.rutas,
      adaptador,
      intervaloMs: 3000,
      reloj,
    });

    await simulador.iniciar(2);
    expect(adaptador.eventos).toHaveLength(10);
  });
});
