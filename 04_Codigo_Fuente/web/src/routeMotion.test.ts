import { describe, expect, it } from "vitest";
import type { RouteStop } from "./contracts";
import { poseAt, travelTo } from "./mapMotion";
import {
  busProgress,
  currentLeg,
  measureRoute,
  measureStops,
  pointAt,
  projectProgress,
  sliceRoute,
} from "./routeMotion";

const route = measureRoute({
  type: "LineString",
  coordinates: [
    [0, 0],
    [0, 0],
    [4, 0],
    [4, 2],
  ],
});
const point = (lng: number, lat: number) => ({ lng, lat });
function stop(
  id: string,
  longitude: number,
  latitude: number,
  sequence: number,
  progress?: number,
): RouteStop {
  return {
    stopId: id,
    sequence,
    progress,
    name: id,
    location: point(longitude, latitude),
    code: id,
    addressHint: null,
    estimatedOffsetSeconds: 0,
  };
}

describe("seguimiento sobre el trazado", () => {
  it("recorre los vértices según la longitud y cambia el rumbo al doblar", () => {
    expect(pointAt(route, 1 / 3)).toEqual({ point: point(2, 0), heading: 90 });
    expect(pointAt(route, 5 / 6)).toEqual({ point: point(4, 1), heading: 0 });
    expect(sliceRoute(route, 1 / 3, 5 / 6)?.coordinates).toEqual([
      [2, 0],
      [4, 0],
      [4, 1],
    ]);
    expect(projectProgress(route, point(4.05, 1))).toBeCloseTo(5 / 6);
  });

  it("respeta los extremos del servidor y usa la proyección si el contrato anterior los omite", () => {
    const stops = measureStops(route, [
      stop("D", 4, 2, 4),
      stop("A", 0, 0, 1, 0),
      stop("B", 3, 0, 2, 1 / 3),
      stop("C", 4, 1, 3),
    ]);
    const progress = busProgress(route, {
      position: point(4.05, 0.2),
      snappedPosition: point(4, 0.2),
      routeProgress: null,
    })!;
    expect(currentLeg(stops, progress, {})).toMatchObject({
      previous: { id: "B" },
      next: { id: "C" },
    });
    expect(
      currentLeg(stops, progress, { previousStopId: "C", nextStopId: "D" }),
    ).toMatchObject({ start: 5 / 6, end: 1 });
    expect(
      currentLeg(stops, 1, { previousStopId: "D", nextStopId: null }).next,
    ).toBeUndefined();
    expect(
      busProgress(route, {
        position: point(4, 2),
        snappedPosition: null,
        routeProgress: 0,
      }),
    ).toBe(0);
  });

  it("retoma una transición en curso y realiza el giro corto", () => {
    const start = travelTo(
      undefined,
      {
        point: point(2, 0),
        route,
        progress: 1 / 3,
        heading: 350,
        sampleAt: 100,
      },
      100,
      false,
    );
    const next = travelTo(
      start,
      { point: point(4, 2), route, progress: 1, heading: 10, sampleAt: 1100 },
      200,
      false,
    );
    const halfway = poseAt(next, 700, false);
    expect(halfway.heading).toBe(0);
    expect(halfway.point.lng).toBeCloseTo(4);
    expect(halfway.point.lat).toBeCloseTo(0);
    expect(travelTo(next, next.target, 800, false)).toBe(next);
    const redirected = travelTo(
      next,
      { ...next.target, progress: 5 / 6 },
      700,
      false,
    );
    expect(poseAt(redirected, 700, false).point).toEqual(halfway.point);
  });

  it("salta al destino con movimiento reducido o cuando la posición es antigua", () => {
    const start = travelTo(
      undefined,
      { point: point(2, 0), route, progress: 1 / 3 },
      0,
      false,
    );
    const target = { point: point(4, 2), route, progress: 1 };
    expect(poseAt(travelTo(start, target, 10, false), 10, true)).toMatchObject({
      point: point(4, 2),
      moving: false,
    });
    expect(
      poseAt(travelTo(start, { ...target, stale: true }, 10, false), 10, false),
    ).toMatchObject({ point: point(4, 2), moving: false });
    expect(
      poseAt(travelTo(start, { point: point(2, 2) }, 10, false), 10, false),
    ).toMatchObject({ point: point(2, 2), moving: false });
  });
});
