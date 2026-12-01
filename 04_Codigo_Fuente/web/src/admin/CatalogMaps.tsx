import { lazy, Suspense, useState } from "react";
import type { Theme } from "../config";
import type { LineString, Point, Route, RouteDetail, Stop } from "../contracts";
import { useCatalog, useQuery } from "../hooks";
import { session } from "../session";
import { pointText, t } from "../text";
import {
  ActionFeedback,
  Dialog,
  field,
  formData,
  Loading,
  Notice,
  useAction,
} from "../ui";
import type { MapMarker } from "../TransportMap";
import {
  activeFilter,
  EditButton,
  Records,
  StateBadge,
  useRecords,
} from "./table";

const TransportMap = lazy(() => import("../TransportMap"));

function validPoint(lat: number, lng: number) {
  return (
    Number.isFinite(lat) &&
    Math.abs(lat) <= 90 &&
    Number.isFinite(lng) &&
    Math.abs(lng) <= 180
  );
}

export function parseLineString(value: unknown): LineString {
  if (
    value &&
    typeof value === "object" &&
    "type" in value &&
    value.type === "Feature" &&
    "geometry" in value
  )
    value = value.geometry;
  if (
    !value ||
    typeof value !== "object" ||
    !("type" in value) ||
    value.type !== "LineString" ||
    !("coordinates" in value) ||
    !Array.isArray(value.coordinates)
  )
    throw new Error(t.invalidShape);
  const coordinates: [number, number][] = value.coordinates.map(
    (point: unknown) => {
      if (
        !Array.isArray(point) ||
        point.length !== 2 ||
        typeof point[0] !== "number" ||
        typeof point[1] !== "number" ||
        !validPoint(point[1], point[0])
      )
        throw new Error(t.invalidVertex);
      return [point[0], point[1]];
    },
  );
  if (new Set(coordinates.map((point) => point.join(","))).size < 2)
    throw new Error(t.notEnoughVertices);
  return { type: "LineString", coordinates };
}

function PointInputs({
  lat,
  lng,
  onChange,
}: {
  lat: string;
  lng: string;
  onChange: (lat: string, lng: string) => void;
}) {
  return (
    <div className="form-columns">
      <label>
        {t.lat}
        <input
          type="number"
          step="any"
          min={-90}
          max={90}
          value={lat}
          onChange={(event) => onChange(event.target.value, lng)}
        />
      </label>
      <label>
        {t.length}
        <input
          type="number"
          step="any"
          min={-180}
          max={180}
          value={lng}
          onChange={(event) => onChange(lat, event.target.value)}
        />
      </label>
    </div>
  );
}

function StopEditor({
  item,
  theme,
  onClose,
  onSaved,
}: {
  item?: Stop;
  theme: Theme;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [lat, setLat] = useState(item?.location.lat.toString() ?? "");
  const [lng, setLng] = useState(item?.location.lng.toString() ?? "");
  const [pointError, setPointError] = useState("");
  const action = useAction();
  const point =
    lat && lng && validPoint(Number(lat), Number(lng))
      ? { lat: Number(lat), lng: Number(lng) }
      : undefined;
  const choose = (lat: string, lng: string) => {
    setLat(lat);
    setLng(lng);
    setPointError("");
  };
  return (
    <Dialog
      title={item ? t.editStop : t.createStop}
      onClose={() => {
        if (!action.pending) onClose();
      }}
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          const data = formData(event);
          if (!point) {
            setPointError(t.stopPointPrompt);
            return;
          }
          void action.run(async () => {
            await session.request(
              "/admin/stops" + (item ? "/" + item.id : ""),
              {
                method: item ? "PATCH" : "POST",
                body: {
                  code: field(data, "code").trim(),
                  name: field(data, "name").trim(),
                  addressHint: field(data, "address").trim() || null,
                  isActive: data.has("active"),
                  location: point,
                },
              },
            );
            onSaved();
          });
        }}
      >
        <div className="form-columns">
          <label>
            {t.code}
            <input
              name="code"
              required
              maxLength={32}
              defaultValue={item?.code}
            />
          </label>
          <label>
            {t.name}
            <input
              name="name"
              required
              maxLength={120}
              defaultValue={item?.name}
            />
          </label>
        </div>
        <label>
          {t.locationHint}
          <input
            name="address"
            maxLength={180}
            defaultValue={item?.addressHint ?? ""}
          />
        </label>
        <p className="muted">{t.stopPointPrompt}</p>
        <Suspense fallback={<Loading />}>
          <TransportMap
            theme={theme}
            focusKey={item?.id}
            label={t.chooseStopPoint}
            markers={
              point
                ? [{ id: "stop", point, label: t.selectedStop, kind: "stop" }]
                : []
            }
            onPick={(point) => choose(String(point.lat), String(point.lng))}
          />
        </Suspense>
        <PointInputs lat={lat} lng={lng} onChange={choose} />
        {pointError && <Notice error>{pointError}</Notice>}
        <label className="check">
          <input
            name="active"
            type="checkbox"
            defaultChecked={item?.isActive ?? true}
          />
          {t.stopActive}
        </label>
        <ActionFeedback action={action} />
        <button className="primary" disabled={action.pending}>
          {t.save}
        </button>
      </form>
    </Dialog>
  );
}

export function Stops({ theme }: { theme: Theme }) {
  const records = useRecords<Stop>("/admin/stops");
  const [editor, setEditor] = useState<Stop | "new">();
  return (
    <>
      <div className="section-actions">
        <button className="primary" onClick={() => setEditor("new")}>
          {t.createStop}
        </button>
      </div>
      <Records
        state={records}
        title={t.stops}
        filters={[{ name: "q", label: t.search }, activeFilter]}
        columns={[
          { label: t.code, cell: (row) => <strong>{row.code}</strong> },
          { label: t.name, cell: (row) => row.name },
          {
            label: t.location,
            cell: (row) => (
              <span>
                {row.addressHint ||
                  pointText(row.location.lat, row.location.lng)}
              </span>
            ),
          },
          {
            label: t.status,
            cell: (row) => <StateBadge active={row.isActive} />,
          },
          {
            label: t.action,
            cell: (row) => (
              <EditButton label={row.name} onClick={() => setEditor(row)} />
            ),
          },
        ]}
      />
      {editor && (
        <StopEditor
          theme={theme}
          item={editor === "new" ? undefined : editor}
          onClose={() => setEditor(undefined)}
          onSaved={() => {
            setEditor(undefined);
            records.refresh();
          }}
        />
      )}
    </>
  );
}

function RouteEditor({
  item,
  theme,
  onClose,
  onSaved,
}: {
  item?: RouteDetail;
  theme: Theme;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [coordinates, setCoordinates] = useState<[number, number][]>(
    item?.geometry.coordinates ?? [],
  );
  const [color, setColor] = useState(item?.colorHex ?? "#087d66");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [geometryError, setGeometryError] = useState("");
  const [focusKey, setFocusKey] = useState(item?.id ?? "new");
  const action = useAction();
  const geometry: LineString = { type: "LineString", coordinates };
  const add = ({ lat, lng }: Point) => {
    setCoordinates((current) => [...current, [lng, lat]]);
    setGeometryError("");
  };
  const importGeometry = async (file: File) => {
    try {
      if (file.size > 240000) throw new Error(t.shapeTooLarge);
      const imported = parseLineString(
        JSON.parse(await file.text()) as unknown,
      );
      setCoordinates(imported.coordinates);
      setFocusKey(crypto.randomUUID());
      setGeometryError("");
    } catch (reason) {
      setGeometryError(
        reason instanceof SyntaxError
          ? t.invalidJson
          : reason instanceof Error
            ? reason.message
            : t.invalidResponse,
      );
    }
  };
  const vertices: MapMarker[] =
    coordinates.length <= 150
      ? coordinates.map(([lng, lat], index) => ({
          id: String(index),
          label: "Vértice " + (index + 1),
          kind: "vertex",
          point: { lat, lng },
        }))
      : [];
  return (
    <Dialog
      title={item ? t.editRoute : t.createRoute}
      onClose={() => {
        if (!action.pending) onClose();
      }}
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          const data = formData(event);
          let line: LineString;
          try {
            line = parseLineString(geometry);
          } catch (reason) {
            setGeometryError(
              reason instanceof Error ? reason.message : t.invalidResponse,
            );
            return;
          }
          void action.run(async () => {
            await session.request(
              "/admin/routes" + (item ? "/" + item.id : ""),
              {
                method: item ? "PATCH" : "POST",
                body: {
                  code: field(data, "code").trim(),
                  name: field(data, "name").trim(),
                  description: field(data, "description").trim() || null,
                  colorHex: color,
                  geometry: line,
                  isActive: data.has("active"),
                },
              },
            );
            onSaved();
          });
        }}
      >
        <div className="form-columns">
          <label>
            {t.code}
            <input
              name="code"
              required
              maxLength={32}
              defaultValue={item?.code}
            />
          </label>
          <label>
            {t.name}
            <input
              name="name"
              required
              maxLength={120}
              defaultValue={item?.name}
            />
          </label>
        </div>
        <label>
          {t.description}
          <textarea
            name="description"
            rows={2}
            defaultValue={item?.description ?? ""}
          />
        </label>
        <label>
          {t.routeColor}
          <input
            type="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
          />
        </label>
        <fieldset>
          <legend>{t.routeShape}</legend>
          <p className="muted">{t.routeShapePrompt}</p>
          <Suspense fallback={<Loading />}>
            <TransportMap
              theme={theme}
              focusKey={focusKey}
              label={t.drawRoute}
              geometry={geometry}
              color={color}
              markers={vertices}
              onPick={add}
            />
          </Suspense>
          <PointInputs
            lat={lat}
            lng={lng}
            onChange={(lat, lng) => {
              setLat(lat);
              setLng(lng);
            }}
          />
          <div className="button-row">
            <button
              type="button"
              disabled={!lat || !lng || !validPoint(Number(lat), Number(lng))}
              onClick={() => add({ lat: Number(lat), lng: Number(lng) })}
            >
              {t.addVertex}
            </button>
            <button
              type="button"
              disabled={!coordinates.length}
              onClick={() => setCoordinates((current) => current.slice(0, -1))}
            >
              {t.undoVertex}
            </button>
            <button
              type="button"
              disabled={!coordinates.length}
              onClick={() => setCoordinates([])}
            >
              {t.clearShape}
            </button>
          </div>
          <p className="muted" aria-live="polite">
            {coordinates.length} vértices
          </p>
          <label>
            {t.importGeojson}
            <input
              type="file"
              accept=".geojson,.json,application/geo+json,application/json"
              onChange={(event) => {
                const input = event.currentTarget;
                const file = input.files?.[0];
                if (file) void importGeometry(file);
                input.value = "";
              }}
            />
          </label>
          {geometryError && <Notice error>{geometryError}</Notice>}
        </fieldset>
        <label className="check">
          <input
            name="active"
            type="checkbox"
            defaultChecked={item?.isActive ?? true}
          />
          {t.routeActive}
        </label>
        <ActionFeedback action={action} />
        <button className="primary" disabled={action.pending}>
          {t.save}
        </button>
      </form>
    </Dialog>
  );
}

type StopEntry = { key: string; stopId: string; offset: number };
function SequenceEditor({
  item,
  onClose,
  onSaved,
}: {
  item: RouteDetail;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [entries, setEntries] = useState<StopEntry[]>(() =>
    item.stops.map((stop) => ({
      key: String(stop.sequence),
      stopId: stop.stopId,
      offset: stop.estimatedOffsetSeconds,
    })),
  );
  const catalog = useCatalog<Stop>("/admin/stops");
  const action = useAction();
  const change = (key: string, fields: Partial<StopEntry>) =>
    setEntries((rows) =>
      rows.map((row) => (row.key === key ? { ...row, ...fields } : row)),
    );
  const move = (index: number, offset: number) => {
    setEntries((rows) => {
      const copy = [...rows];
      [copy[index], copy[index + offset]] = [copy[index + offset], copy[index]];
      return copy;
    });
  };
  return (
    <Dialog
      title={"Secuencia de paradas · " + item.code}
      onClose={() => {
        if (!action.pending) onClose();
      }}
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(async () => {
            const stops = entries.map((row, index) => ({
              stopId: row.stopId,
              sequence: index + 1,
              estimatedOffsetSeconds: row.offset,
            }));
            await session.request("/admin/routes/" + item.id + "/stops", {
              method: "PUT",
              body: { stops },
            });
            onSaved();
          });
        }}
      >
        {!catalog.data && !catalog.error && <Loading />}
        {catalog.error && <Notice error>{catalog.error}</Notice>}
        {catalog.data?.length === 0 && <p>{t.noStopsToAdd}</p>}
        {entries.length === 0 && <p className="muted">{t.noStops}</p>}
        <ol className="sequence-list">
          {entries.map((row, index) => (
            <li key={row.key}>
              <label>
                {t.stop}
                {index + 1}
                <select
                  required
                  value={row.stopId}
                  onChange={(event) =>
                    change(row.key, { stopId: event.target.value })
                  }
                >
                  <option value="">{t.selectStop}</option>
                  {row.stopId &&
                    !catalog.data?.some((item) => item.id === row.stopId) && (
                      <option value={row.stopId}>
                        {item.stops.find((value) => value.stopId === row.stopId)
                          ?.name ?? row.stopId}
                      </option>
                    )}
                  {catalog.data?.map((stop) => (
                    <option key={stop.id} value={stop.id}>
                      {stop.code} · {stop.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t.departureOffset}
                <input
                  required
                  type="number"
                  min={0}
                  max={2147483647}
                  value={row.offset}
                  onChange={(event) =>
                    change(row.key, { offset: Number(event.target.value) })
                  }
                />
              </label>
              <div className="button-row">
                <button
                  type="button"
                  aria-label={"Subir parada " + (index + 1)}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={"Bajar parada " + (index + 1)}
                  disabled={index === entries.length - 1}
                  onClick={() => move(index, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  aria-label={"Quitar parada " + (index + 1)}
                  onClick={() =>
                    setEntries((rows) =>
                      rows.filter((value) => value.key !== row.key),
                    )
                  }
                >
                  {t.removeStop}
                </button>
              </div>
            </li>
          ))}
        </ol>
        <button
          type="button"
          disabled={!catalog.data?.length}
          onClick={() =>
            setEntries((rows) => [
              ...rows,
              { key: crypto.randomUUID(), stopId: "", offset: 0 },
            ])
          }
        >
          {t.addStop}
        </button>
        <ActionFeedback action={action} />
        <button className="primary" disabled={action.pending}>
          {t.save}
        </button>
      </form>
    </Dialog>
  );
}

export function Routes({ theme }: { theme: Theme }) {
  const records = useRecords<Route>("/admin/routes");
  const [editor, setEditor] = useState<
    { id: string; kind: "edit" | "sequence" } | "new"
  >();
  const detail = useQuery<RouteDetail>(
    editor && editor !== "new" ? "/routes/" + editor.id : null,
  );
  const close = () => setEditor(undefined);
  const saved = () => {
    close();
    records.refresh();
  };
  return (
    <>
      <div className="section-actions">
        <button className="primary" onClick={() => setEditor("new")}>
          {t.createRoute}
        </button>
      </div>
      <Records
        state={records}
        title={t.routes}
        columns={[
          {
            label: t.code,
            cell: (item) => (
              <span
                className="route-code"
                style={{ borderInlineStartColor: item.colorHex }}
              >
                {item.code}
              </span>
            ),
          },
          { label: t.name, cell: (item) => item.name },
          {
            label: t.length,
            cell: (item) => Math.round(item.lengthMeters) + " m",
          },
          { label: t.stops, cell: (item) => item.stopsCount },
          {
            label: t.status,
            cell: (item) => <StateBadge active={item.isActive} />,
          },
          {
            label: t.action,
            cell: (item) => (
              <div className="button-row">
                <EditButton
                  label={item.name}
                  onClick={() => setEditor({ id: item.id, kind: "edit" })}
                />
                <button
                  className="quiet"
                  aria-label={"Secuencia de " + item.name}
                  onClick={() => setEditor({ id: item.id, kind: "sequence" })}
                >
                  {t.sequence}
                </button>
              </div>
            ),
          },
        ]}
      />
      {editor &&
        (editor === "new" ? (
          <RouteEditor theme={theme} onClose={close} onSaved={saved} />
        ) : detail.data ? (
          editor.kind === "edit" ? (
            <RouteEditor
              theme={theme}
              item={detail.data}
              onClose={close}
              onSaved={saved}
            />
          ) : (
            <SequenceEditor
              item={detail.data}
              onClose={close}
              onSaved={saved}
            />
          )
        ) : (
          <Dialog
            title={editor.kind === "edit" ? t.editRoute : t.stopSequence}
            onClose={close}
          >
            {detail.error ? <Notice error>{detail.error}</Notice> : <Loading />}
          </Dialog>
        ))}
    </>
  );
}
