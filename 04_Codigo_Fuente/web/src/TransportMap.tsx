import { useEffect, useId, useRef, useState } from "react";
import * as maplibre from "maplibre-gl";
import type {
  Map as LibreMap,
  StyleSpecification,
  GeoJSONSource,
} from "maplibre-gl";
import { Protocol } from "pmtiles";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { styleUrl, type Theme } from "./config";
import type { LineString, Point } from "./contracts";
import { t } from "./text";

const protocol = new Protocol();
maplibre.setWorkerUrl(workerUrl);
maplibre.addProtocol("pmtiles", protocol.tile);
const center: [number, number] = [-73.12, 7.115];
const empty = { type: "FeatureCollection" as const, features: [] };

function neutral(theme: Theme): StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [
      {
        id: "background",
        type: "background",
        paint: {
          "background-color": theme === "light" ? "#e8efeb" : "#162725",
        },
      },
    ],
  };
}

const trustedResource = (address: string, origin: string) => {
  try {
    return (
      new URL(address.replace(/^pmtiles:\/\//, ""), origin).origin === origin
    );
  } catch {
    return false;
  }
};

export type MapMarker = {
  id: string;
  point: Point;
  label: string;
  kind: "stop" | "bus" | "stale" | "vertex";
  selected?: boolean;
  onClick?: () => void;
};
type Pin = { marker: maplibre.Marker; node: HTMLElement; onClick?: () => void };
type Props = {
  theme: Theme;
  geometry?: LineString;
  color?: string;
  markers: MapMarker[];
  focusKey?: string;
  onPick?: (point: Point) => void;
  label?: string;
};

export default function TransportMap({
  theme,
  geometry,
  color = "#087d66",
  markers,
  focusKey,
  onPick,
  label = t.map,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const pinsById = useRef(new Map<string, Pin>());
  const [ready, setReady] = useState(0);
  const styleLoaded = useRef(false);
  const [failed, setFailed] = useState(false);
  // Atribución de OpenStreetMap (obligatoria por la ODbL) en un botón compacto que se despliega.
  const [creditOpen, setCreditOpen] = useState(false);
  const creditId = useId();
  const [base, setBase] = useState(false);
  const fit = useRef<string | undefined>(undefined);
  const initialTheme = useRef(theme);
  const allowedOrigin = useRef("");
  const initialStyle = useRef(true);

  useEffect(() => {
    if (!host.current) return;
    let instance: LibreMap;
    try {
      instance = new maplibre.Map({
        container: host.current,
        style: neutral(initialTheme.current),
        center,
        zoom: 12,
        attributionControl: false,
        renderWorldCopies: false,
        transformRequest: (url) =>
          trustedResource(url, allowedOrigin.current)
            ? { url }
            : { url: "data:application/json,%7B%7D" },
      });
    } catch {
      setFailed(true);
      return;
    }
    map.current = instance;
    const pins = pinsById.current;
    const loaded = () => {
      styleLoaded.current = true;
      setReady((value) => value + 1);
    };
    instance.on("style.load", loaded);
    instance.addControl(
      new maplibre.NavigationControl({ showCompass: false }),
      "top-right",
    );
    const labels = host.current.querySelectorAll<HTMLButtonElement>(
      ".maplibregl-ctrl-zoom-in,.maplibregl-ctrl-zoom-out",
    );
    [t.mapZoomIn, t.mapZoomOut].forEach((value, index) => {
      labels[index]?.setAttribute("aria-label", value);
      labels[index]?.setAttribute("title", value);
    });
    return () => {
      styleLoaded.current = false;
      pins.forEach((pin) => pin.marker.remove());
      pins.clear();
      instance.off("style.load", loaded);
      instance.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const controller = new AbortController();
    setBase(false);
    const replaceStyle = (style: StyleSpecification | string) => {
      styleLoaded.current = false;
      instance.setStyle(style, { diff: false });
    };
    const fallback = () => {
      if (!controller.signal.aborted)
        replaceStyle(neutral(theme));
    };
    if (!initialStyle.current) fallback();
    initialStyle.current = false;
    const configured = styleUrl(theme);
    if (!configured) return () => controller.abort();
    const url = new URL(configured, window.location.href);
    allowedOrigin.current = url.origin;
    const probe = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(3000),
    ]);
    void fetch(url, { signal: probe, credentials: "omit", redirect: "error" })
      .then(async (response) => {
        if (!response.ok) throw new Error(t.mapUnavailable);
        const value: unknown = await response.json();
        if (
          !value ||
          typeof value !== "object" ||
          !("version" in value) ||
          value.version !== 8
        )
          throw new Error(t.mapUnavailable);
        if (!controller.signal.aborted) {
          replaceStyle(url.href);
          setBase(true);
        }
      })
      .catch(fallback);
    return () => controller.abort();
  }, [theme]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !styleLoaded.current) return;
    const data =
      geometry && geometry.coordinates.length > 1
        ? {
            type: "FeatureCollection" as const,
            features: [{ type: "Feature" as const, properties: {}, geometry }],
          }
        : empty;
    const source = instance.getSource<GeoJSONSource>("app-bus-route");
    if (source) {
      source.setData(data);
      instance.setPaintProperty("app-bus-route", "line-color", color);
      return;
    }
    instance.addSource("app-bus-route", { type: "geojson", data });
    instance.addLayer({
      id: "app-bus-route-border",
      type: "line",
      source: "app-bus-route",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-opacity": 0.85, "line-width": 8 },
    });
    instance.addLayer({
      id: "app-bus-route",
      type: "line",
      source: "app-bus-route",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": color, "line-width": 4.5 },
    });
  }, [ready, geometry, color]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const pins = pinsById.current;
    const present = new Set(markers.map((marker) => marker.id));
    for (const [id, pin] of pins) {
      if (!present.has(id)) {
        pin.marker.remove();
        pins.delete(id);
      }
    }
    markers.forEach(({ id, point, label: title, kind, selected, onClick }) => {
      let pin = pins.get(id);
      if (!pin) {
        const node = document.createElement(onClick ? "button" : "span");
        node.classList.add("map-pin");
        if (node instanceof HTMLButtonElement) {
          node.type = "button";
          node.addEventListener("click", (event) => {
            event.stopPropagation();
            pins.get(id)?.onClick?.();
          });
        }
        const marker = new maplibre.Marker({ element: node })
          .setLngLat([point.lng, point.lat])
          .addTo(instance);
        pin = { marker, node };
        pins.set(id, pin);
      }
      const { node, marker } = pin;
      pin.onClick = onClick;
      node.classList.remove("stop", "bus", "stale", "vertex");
      node.classList.add(kind);
      node.classList.toggle("selected", !!selected);
      node.title = title;
      node.setAttribute("aria-label", title);
      if (kind === "bus" || kind === "stale") node.textContent = "▰";
      if (onClick) node.setAttribute("aria-pressed", String(!!selected));
      marker.setLngLat([point.lng, point.lat]);
    });
    if (focusKey !== undefined && fit.current !== focusKey) {
      const bounds = new maplibre.LngLatBounds();
      geometry?.coordinates.forEach((point) => bounds.extend(point));
      markers
        .filter((item) => item.kind === "stop" || item.kind === "vertex")
        .forEach((item) => bounds.extend([item.point.lng, item.point.lat]));
      if (!bounds.isEmpty()) {
        instance.fitBounds(bounds, { padding: 55, duration: 0, maxZoom: 15 });
        fit.current = focusKey;
      }
    }
  }, [markers, focusKey, geometry]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !onPick) return;
    const pick = (event: { lngLat: { lat: number; lng: number } }) => {
      const { lat, lng } = event.lngLat;
      onPick({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
    };
    instance.getCanvas().style.cursor = "crosshair";
    instance.on("click", pick);
    return () => {
      instance.off("click", pick);
      instance.getCanvas().style.cursor = "";
    };
  }, [onPick]);

  return (
    <div className={"transport-map" + (failed ? " map-failed" : "")}>
      <div ref={host} className="map-canvas" role="region" aria-label={label} />
      {failed ? (
        <p role="status">{t.mapUnavailable}</p>
      ) : (
        <span className="map-label">{base ? t.ownMap : t.neutralMap}</span>
      )}
      <div className={"map-credit" + (creditOpen ? " open" : "")}>
        {creditOpen && (
          <a
            id={creditId}
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
          >
            {t.osmCredit}
          </a>
        )}
        <button
          type="button"
          className="map-credit-toggle"
          aria-label={t.mapCredits}
          title={t.mapCredits}
          aria-expanded={creditOpen}
          aria-controls={creditOpen ? creditId : undefined}
          onClick={() => setCreditOpen((open) => !open)}
        >
          i
        </button>
      </div>
    </div>
  );
}
