import type { LineString, Point, Position, RouteStop } from "./contracts";

type Coordinate = [number, number];
type Edge = { from: Coordinate; to: Coordinate; start: number; length: number };
export type RouteMeasure = { edges: Edge[]; length: number };
type MeasuredStop = { id: string; name: string; progress: number };

const unit = (value: number) => Math.max(0, Math.min(1, value));
const validProgress = (value: number | null | undefined): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= 0 &&
  value <= 1;

export function measureRoute(geometry: LineString): RouteMeasure {
  const edges: Edge[] = [];
  let length = 0;
  for (let i = 1; i < geometry.coordinates.length; i++) {
    const from = geometry.coordinates[i - 1];
    const to = geometry.coordinates[i];
    // Fracción cartesiana en EPSG:4326, como ST_LineLocatePoint sobre geometry.
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (!(distance > 0) || !Number.isFinite(distance)) continue;
    edges.push({ from, to, start: length, length: distance });
    length += distance;
  }
  return { edges, length };
}

const radians = Math.PI / 180;
const headingFor = (edge: Edge) =>
  (Math.atan2(
    (edge.to[0] - edge.from[0]) *
      Math.cos(((edge.to[1] + edge.from[1]) * radians) / 2),
    edge.to[1] - edge.from[1],
  ) /
    radians +
    360) %
  360;

export function pointAt(route: RouteMeasure, progress: number) {
  const distance = unit(progress) * route.length;
  let lo = 0;
  let hi = route.edges.length - 1;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    const edge = route.edges[middle];
    if (distance < edge.start + edge.length) hi = middle;
    else lo = middle + 1;
  }
  const edge = route.edges[lo];
  if (!edge) return undefined;
  const fraction = unit((distance - edge.start) / edge.length);
  return {
    point: {
      lng: edge.from[0] + (edge.to[0] - edge.from[0]) * fraction,
      lat: edge.from[1] + (edge.to[1] - edge.from[1]) * fraction,
    },
    heading: headingFor(edge),
  };
}

export function projectProgress(
  route: RouteMeasure,
  point: Point,
  minimum = 0,
) {
  if (!route.length) return undefined;
  let progress = minimum;
  let best = Infinity;
  for (const edge of route.edges) {
    const floor = Math.max(
      0,
      (minimum * route.length - edge.start) / edge.length,
    );
    if (floor > 1) continue;
    const dx = edge.to[0] - edge.from[0];
    const dy = edge.to[1] - edge.from[1];
    const fraction = Math.max(
      floor,
      unit(
        ((point.lng - edge.from[0]) * dx + (point.lat - edge.from[1]) * dy) /
          edge.length ** 2,
      ),
    );
    const distance =
      (point.lng - edge.from[0] - dx * fraction) ** 2 +
      (point.lat - edge.from[1] - dy * fraction) ** 2;
    if (distance < best) {
      best = distance;
      progress = unit((edge.start + fraction * edge.length) / route.length);
    }
  }
  return progress;
}

export function measureStops(
  route: RouteMeasure,
  stops: RouteStop[],
): MeasuredStop[] {
  let minimum = 0;
  return [...stops]
    .sort((a, b) => a.sequence - b.sequence)
    .flatMap((stop) => {
      const progress = validProgress(stop.progress)
        ? stop.progress
        : projectProgress(route, stop.location, minimum);
      if (progress === undefined) return [];
      minimum = Math.max(minimum, progress);
      return [{ id: stop.stopId, name: stop.name, progress }];
    });
}

export function busProgress(
  route: RouteMeasure,
  bus: Pick<Position, "position" | "snappedPosition" | "routeProgress">,
) {
  return validProgress(bus.routeProgress)
    ? bus.routeProgress
    : projectProgress(route, bus.snappedPosition ?? bus.position);
}

export function currentLeg(
  stops: MeasuredStop[],
  progress: number,
  bus: Pick<Position, "previousStopId" | "nextStopId">,
) {
  const previous =
    bus.previousStopId === null
      ? undefined
      : (stops.find((stop) => stop.id === bus.previousStopId) ??
        stops.reduce<MeasuredStop | undefined>(
          (last, stop) => (stop.progress <= progress + 1e-8 ? stop : last),
          undefined,
        ));
  const next =
    bus.nextStopId === null
      ? undefined
      : (stops.find((stop) => stop.id === bus.nextStopId) ??
        stops.find((stop) => stop.progress > progress + 1e-8));
  return {
    previous,
    next,
    start: previous?.progress ?? 0,
    end: next?.progress ?? 1,
  };
}

export function sliceRoute(
  route: RouteMeasure,
  start: number,
  end: number,
): LineString | undefined {
  const first = pointAt(route, start);
  const last = pointAt(route, end);
  if (!first || !last || end <= start) return undefined;
  return {
    type: "LineString",
    coordinates: [
      [first.point.lng, first.point.lat],
      ...route.edges
        .filter((edge) => {
          const progress = (edge.start + edge.length) / route.length;
          return progress > start && progress < end;
        })
        .map((edge) => edge.to),
      [last.point.lng, last.point.lat],
    ],
  };
}

export function turnHeading(from: number, to: number, fraction: number) {
  const delta = ((to - from + 540) % 360) - 180;
  return (from + delta * fraction + 360) % 360;
}

export function motionFraction(
  elapsed: number,
  duration: number,
  reduced: boolean,
) {
  return reduced || duration <= 0 ? 1 : unit(elapsed / duration);
}
