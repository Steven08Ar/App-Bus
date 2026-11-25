import {
  calcularRumboGrados,
  construirSegmentos,
  distanciaMetros,
  interpolarEnRuta,
  longitudTotalMetros,
  ordenarParadasEnRuta,
  proyectarParadaEnRuta,
} from '../src/geometria';
import { Coordenada, Parada } from '../src/tipos';

describe('geometria', () => {
  test('distanciaMetros retorna 0 para coordenadas iguales y es simétrica', () => {
    const a: Coordenada = { lat: 7.12, lng: -73.12 };
    const b: Coordenada = { lat: 7.13, lng: -73.12 };

    expect(distanciaMetros(a, a)).toBe(0);

    const dAB = distanciaMetros(a, b);
    const dBA = distanciaMetros(b, a);
    expect(dAB).toBeCloseTo(dBA, 6);
    // 0.01 grados de latitud son aproximadamente 1.11 km
    expect(dAB).toBeGreaterThan(1100);
    expect(dAB).toBeLessThan(1125);
  });

  test('calcularRumboGrados calcula direcciones cardinales correctamente', () => {
    const centro: Coordenada = { lat: 7.1, lng: -73.1 };
    expect(calcularRumboGrados(centro, centro)).toBe(0);
    expect(calcularRumboGrados(centro, { lat: 7.11, lng: -73.1 })).toBeCloseTo(0, 1);
    expect(calcularRumboGrados(centro, { lat: 7.1, lng: -73.09 })).toBeCloseTo(90, 1);
    expect(calcularRumboGrados(centro, { lat: 7.09, lng: -73.1 })).toBeCloseTo(180, 1);
    expect(calcularRumboGrados(centro, { lat: 7.1, lng: -73.11 })).toBeCloseTo(270, 1);
  });

  test('construirSegmentos valida mínimo 2 puntos y acumula distancias', () => {
    expect(() => construirSegmentos([{ lat: 7.1, lng: -73.1 }])).toThrow();

    const puntos: Coordenada[] = [
      { lat: 7.1, lng: -73.12 },
      { lat: 7.11, lng: -73.12 },
      { lat: 7.11, lng: -73.11 },
    ];
    const segmentos = construirSegmentos(puntos);
    expect(segmentos).toHaveLength(2);
    expect(segmentos[0].distanciaInicioMetros).toBe(0);
    expect(segmentos[1].distanciaInicioMetros).toBeCloseTo(segmentos[0].longitudMetros, 6);

    const total = longitudTotalMetros(segmentos);
    expect(total).toBeCloseTo(segmentos[0].longitudMetros + segmentos[1].longitudMetros, 6);
  });

  test('interpolarEnRuta interpola inicio, punto medio, transición de segmento y fin', () => {
    const puntos: Coordenada[] = [
      { lat: 7.1, lng: -73.12 },
      { lat: 7.11, lng: -73.12 },
      { lat: 7.12, lng: -73.12 },
    ];
    const segmentos = construirSegmentos(puntos);
    const total = longitudTotalMetros(segmentos);

    const inicio = interpolarEnRuta(segmentos, -50);
    expect(inicio.coordenada).toEqual(puntos[0]);
    expect(inicio.progresoRuta).toBe(0);

    const mitadPrimerSegmento = interpolarEnRuta(segmentos, segmentos[0].longitudMetros / 2);
    expect(mitadPrimerSegmento.coordenada.lat).toBeCloseTo(7.105, 5);
    expect(mitadPrimerSegmento.coordenada.lng).toBeCloseTo(-73.12, 5);
    expect(mitadPrimerSegmento.progresoRuta).toBeCloseTo(0.25, 2);

    const mitadTotal = interpolarEnRuta(segmentos, total / 2);
    expect(mitadTotal.coordenada.lat).toBeCloseTo(7.11, 5);
    expect(mitadTotal.progresoRuta).toBeCloseTo(0.5, 4);

    const fin = interpolarEnRuta(segmentos, total + 100);
    expect(fin.coordenada).toEqual(puntos[2]);
    expect(fin.progresoRuta).toBe(1);
  });

  test('proyectarParadaEnRuta y ordenarParadasEnRuta ordenan paradas sobre la línea', () => {
    const puntos: Coordenada[] = [
      { lat: 7.1, lng: -73.12 },
      { lat: 7.11, lng: -73.12 },
      { lat: 7.12, lng: -73.12 },
    ];
    const segmentos = construirSegmentos(puntos);

    const paradas: Parada[] = [
      {
        id: 'p3',
        rutaId: 'r1',
        orden: 3,
        nombre: 'Parada 3',
        coordenada: { lat: 7.12, lng: -73.12 },
        tiempoEsperaSegundos: 10,
      },
      {
        id: 'p1',
        rutaId: 'r1',
        orden: 1,
        nombre: 'Parada 1',
        coordenada: { lat: 7.1, lng: -73.12 },
        tiempoEsperaSegundos: 10,
      },
      {
        id: 'p2',
        rutaId: 'r1',
        orden: 2,
        nombre: 'Parada 2',
        // Ligeramente desplazada lateralmente para probar proyección ortogonal
        coordenada: { lat: 7.11, lng: -73.1199 },
        tiempoEsperaSegundos: 10,
      },
    ];

    expect(proyectarParadaEnRuta(paradas[1].coordenada, segmentos)).toBeCloseTo(0, 3);
    expect(proyectarParadaEnRuta(paradas[2].coordenada, segmentos)).toBeCloseTo(
      segmentos[0].longitudMetros,
      0,
    );

    const ordenadas = ordenarParadasEnRuta(paradas, segmentos);
    expect(ordenadas.map((item) => item.parada.id)).toEqual(['p1', 'p2', 'p3']);
  });
});
