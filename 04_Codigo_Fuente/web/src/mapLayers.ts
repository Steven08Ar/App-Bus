import type { GeoJSONSource, Map as LibreMap } from "maplibre-gl";
import type { LineString } from "./contracts";
import { sliceRoute, type RouteMeasure } from "./routeMotion";

export type DisplayRoute = { geometry: LineString; color: string };
export type DisplayLeg = { measure: RouteMeasure; start: number; end: number };
const legSource = "app-bus-leg";

function lines(map: LibreMap, id: string, routes: DisplayRoute[]) {
  const data = {
    type: "FeatureCollection" as const,
    features: routes.map(({ geometry, color }) => ({
      type: "Feature" as const,
      geometry,
      properties: { color },
    })),
  };
  const source = map.getSource<GeoJSONSource>(id);
  if (source) source.setData(data);
  else map.addSource(id, { type: "geojson", data });
}

export function drawRoutes(
  map: LibreMap,
  selected: DisplayRoute | undefined,
  otherRoutes: DisplayRoute[],
  tracking: boolean,
) {
  const other = "app-bus-other-routes";
  const main = "app-bus-route";
  lines(map, other, otherRoutes);
  lines(map, main, selected ? [selected] : []);
  if (!map.getLayer(other)) {
    map.addLayer({
      id: other,
      source: other,
      type: "line",
      paint: {
        "line-color": ["get", "color"],
        "line-width": 3,
        "line-opacity": 0.14,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: main + "-border",
      source: main,
      type: "line",
      paint: { "line-color": "#ffffff", "line-width": 8 },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    map.addLayer({
      id: main,
      source: main,
      type: "line",
      paint: { "line-color": ["get", "color"], "line-width": 4.5 },
      layout: { "line-cap": "round", "line-join": "round" },
    });
  }
  map.setPaintProperty(main, "line-opacity", tracking ? 0.35 : 1);
  map.setPaintProperty(
    main + "-border",
    "line-opacity",
    tracking ? 0.23 : 0.85,
  );
}

export function drawLeg(map: LibreMap, leg: DisplayLeg | undefined) {
  if (!leg || !map.getSource(legSource)) lines(map, legSource, []);
  if (map.getLayer(legSource)) return;
  map.addLayer({
    id: legSource + "-border",
    source: legSource,
    type: "line",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#ffffff", "line-width": 12, "line-opacity": 0.92 },
  });
  map.addLayer({
    id: legSource,
    source: legSource,
    type: "line",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": ["get", "color"], "line-width": 8 },
  });
}

export function paintLegProgress(
  map: LibreMap,
  leg: DisplayLeg,
  color: string,
  progress: number,
) {
  if (!map.getSource(legSource)) return;
  const traversed = /^#[\da-f]{6}$/i.test(color) ? color + "85" : "#486675";
  const completed = sliceRoute(leg.measure, 0, progress);
  const remaining = sliceRoute(leg.measure, progress, 1);
  lines(map, legSource, [
    ...(completed ? [{ geometry: completed, color: traversed }] : []),
    ...(remaining ? [{ geometry: remaining, color }] : []),
  ]);
}
