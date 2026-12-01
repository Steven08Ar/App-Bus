import { useEffect, useId, useRef, useState } from "react";
import * as maplibre from "maplibre-gl";
import type { Map as LibreMap, StyleSpecification } from "maplibre-gl";
import { Protocol } from "pmtiles";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { styleUrl, type Theme } from "./config";
import type { LineString, Point } from "./contracts";
import {
  drawLeg,
  drawRoutes,
  paintLegProgress,
  type DisplayLeg,
  type DisplayRoute,
} from "./mapLayers";
import { poseAt, travelTo, type MotionTarget, type Travel } from "./mapMotion";
import { pointAt, type RouteMeasure } from "./routeMotion";
import { useReducedMotion } from "./reducedMotion";
import { t } from "./text";

const protocol = new Protocol();
maplibre.setWorkerUrl(workerUrl);
maplibre.addProtocol("pmtiles", protocol.tile);
const center: [number, number] = [-73.12, 7.115];
const noRoutes: DisplayRoute[] = [];

function neutral(theme: Theme): StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [
      {
        id: "background",
        type: "background",
        paint: {
          "background-color": theme === "light" ? "#eee8da" : "#283749",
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
  legStop?: "previous" | "next";
  motion?: MotionTarget;
  onClick?: () => void;
};
type Pin = {
  marker: maplibre.Marker;
  node: HTMLElement;
  onClick?: () => void;
  travel?: Travel;
  lastTravel?: Travel;
  pose?: ReturnType<typeof poseAt>;
};
type Props = {
  theme: Theme;
  geometry?: LineString;
  otherRoutes?: DisplayRoute[];
  measure?: RouteMeasure;
  leg?: DisplayLeg;
  trackedId?: string;
  following?: boolean;
  onInterrupt?: () => void;
  color?: string;
  markers: MapMarker[];
  focusKey?: string;
  onPick?: (point: Point) => void;
  label?: string;
};

export default function TransportMap({
  theme,
  geometry,
  otherRoutes = noRoutes,
  measure,
  leg,
  trackedId,
  following,
  onInterrupt,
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
  const reduced = useReducedMotion();
  const arrows = useRef<maplibre.Marker[]>([]);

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
      if (!controller.signal.aborted) replaceStyle(neutral(theme));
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
    drawRoutes(
      instance,
      geometry ? { geometry, color } : undefined,
      otherRoutes,
      !!measure,
    );
  }, [ready, geometry, color, otherRoutes, measure]);

  useEffect(() => {
    const instance = map.current;
    if (instance && styleLoaded.current) drawLeg(instance, leg);
  }, [ready, leg]);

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
    markers.forEach(
      ({
        id,
        point,
        label: title,
        kind,
        selected,
        legStop,
        motion,
        onClick,
      }) => {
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
          const marker = new maplibre.Marker({
            element: node,
            rotationAlignment: "map",
          })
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
        node.classList.toggle("leg-previous", legStop === "previous");
        node.classList.toggle("leg-next", legStop === "next");
        node.title = title;
        node.setAttribute("aria-label", title);
        if ((kind === "bus" || kind === "stale") && !node.firstChild) {
          node.setAttribute("role", "img");
          const direction = document.createElement("span");
          direction.className = "bus-direction";
          direction.setAttribute("aria-hidden", "true");
          node.append(direction);
        }
        if (onClick) node.setAttribute("aria-pressed", String(!!selected));
        pin.travel = motion
          ? travelTo(pin.travel, motion, performance.now(), reduced)
          : undefined;
        if (!pin.travel) marker.setLngLat([point.lng, point.lat]);
      },
    );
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
  }, [markers, focusKey, geometry, reduced]);

  useEffect(() => {
    const instance = map.current;
    const initial = measure && pointAt(measure, 0);
    if (!instance || !initial || reduced) return;
    const directionPins = Array.from({ length: 6 }, () => {
      const node = document.createElement("span");
      node.className = "route-direction";
      node.setAttribute("aria-hidden", "true");
      const glyph = document.createElement("span");
      node.append(glyph);
      return new maplibre.Marker({ element: node, rotationAlignment: "map" })
        .setLngLat([initial.point.lng, initial.point.lat])
        .addTo(instance);
    });
    arrows.current = directionPins;
    return () => {
      directionPins.forEach((pin) => pin.remove());
      arrows.current = [];
    };
  }, [measure, reduced]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !following || !onInterrupt) return;
    const interrupt = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) onInterrupt();
    };
    const movements = [
      "movestart",
      "dragstart",
      "zoomstart",
      "rotatestart",
      "pitchstart",
    ] as const;
    movements.forEach((name) => instance.on(name, interrupt));
    return () => movements.forEach((name) => instance.off(name, interrupt));
  }, [following, onInterrupt]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    let frame = 0;
    let lastSplit = -1;
    let lastSplitAt = -Infinity;
    const tick = (now: number) => {
      let moving = false;
      let active: ReturnType<typeof poseAt> | undefined;
      for (const [id, pin] of pinsById.current) {
        if (!pin.travel) continue;
        const settled =
          pin.lastTravel === pin.travel && pin.pose?.moving === false
            ? pin.pose
            : undefined;
        const pose = settled ?? poseAt(pin.travel, now, reduced);
        if (!settled) {
          pin.marker
            .setLngLat([pose.point.lng, pose.point.lat])
            .setRotation(pose.heading);
          pin.node.dataset.heading = String(Math.round(pose.heading));
          pin.lastTravel = pin.travel;
          pin.pose = pose;
        }
        moving ||= pose.moving;
        if (trackedId === id) active = pose;
      }
      if (
        leg &&
        active?.progress !== undefined &&
        now - lastSplitAt >= 80 &&
        styleLoaded.current
      ) {
        const ratio =
          Math.round(
            100 *
              Math.max(
                0,
                Math.min(
                  1,
                  (active.progress - leg.start) / (leg.end - leg.start),
                ),
              ),
          ) / 100;
        if (lastSplit !== ratio) paintLegProgress(instance, leg, color, ratio);
        lastSplit = ratio;
        lastSplitAt = now;
      }
      if (following && active) {
        const center = instance.getCenter();
        const dx = active.point.lng - center.lng;
        const dy = active.point.lat - center.lat;
        const far = Math.abs(dx) + Math.abs(dy) > 0.000003;
        const step = reduced || !far ? 1 : 0.16;
        if (dx || dy)
          instance.jumpTo({
            center: [center.lng + dx * step, center.lat + dy * step],
          });
        moving ||= !reduced && far;
      }
      if (measure && arrows.current.length) {
        const phase = (now % 4500) / 4500;
        arrows.current.forEach((pin, index, pins) => {
          const pose = pointAt(measure, (index + phase) / pins.length);
          if (pose)
            pin
              .setLngLat([pose.point.lng, pose.point.lat])
              .setRotation(pose.heading);
        });
      }
      if (!reduced && (moving || arrows.current.length))
        frame = requestAnimationFrame(tick);
    };
    tick(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [markers, ready, reduced, measure, leg, trackedId, following, color]);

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
        <button
          type="button"
          className="map-credit-toggle"
          aria-label={t.mapCredits}
          title={t.mapCredits}
          aria-expanded={creditOpen}
          aria-controls={creditId}
          onClick={() => setCreditOpen((open) => !open)}
        >
          i
        </button>
        <a
          id={creditId}
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          hidden={!creditOpen}
        >
          {t.osmCredit}
        </a>
      </div>
    </div>
  );
}
