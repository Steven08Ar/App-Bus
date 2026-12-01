import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { Eta, Route, RouteDetail, RouteStop } from "./contracts";
import { useCatalog, useQuery } from "./hooks";
import { positionIsStale, useLive } from "./live";
import { date, t } from "./text";
import type { Theme } from "./config";
import type { MapMarker } from "./TransportMap";
import { Loading, Notice } from "./ui";

const TransportMap = lazy(() => import("./TransportMap"));
const calculation = {
  POSTGIS_EMA: t.liveEstimate,
  SCHEDULE_FALLBACK: t.scheduledEstimate,
  DEGRADED_OFF_ROUTE: t.offRouteEstimate,
};

function StopArrivals({
  stop,
  routeId,
  revision,
}: {
  stop: RouteStop;
  routeId: string;
  revision: number;
}) {
  const eta = useQuery<Eta>(
    "/stops/" + stop.stopId + "/eta",
    { routeId },
    revision,
  );
  return (
    <section className="arrival-panel">
      <h2>{stop.name}</h2>
      {stop.addressHint && <p className="muted">{stop.addressHint}</p>}
      <h3>{t.arrival}</h3>
      {eta.loading && <Loading />}
      {eta.error && <Notice error>{eta.error}</Notice>}
      {eta.data &&
        (eta.data.arrivals.length ? (
          <ul className="arrivals">
            {eta.data.arrivals.map((item) => (
              <li key={item.tripId}>
                <span>
                  <strong>{item.busCode}</strong>
                  <small>{calculation[item.calculationMethod]}</small>
                </span>
                <strong>
                  {item.etaSeconds === 0
                    ? t.arrivalNow
                    : Math.ceil(item.etaSeconds / 60) + " min"}
                </strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t.noArrivals}</p>
        ))}
    </section>
  );
}

export default function Passenger({ theme }: { theme: Theme }) {
  const catalog = useCatalog<Route>("/routes");
  const [chosen, setChosen] = useState("");
  const [selectedStop, setSelectedStop] = useState<{
    id: string;
    routeId: string;
  }>();
  const [now, setNow] = useState(Date.now);
  const [revision, setRevision] = useState(0);
  const routeId = chosen || catalog.data?.[0]?.id;
  const route = useQuery<RouteDetail>(
    routeId ? "/routes/" + routeId : null,
    undefined,
    revision,
  );
  const live = useLive(routeId);
  const geometry = route.data?.geometry;
  const stops = route.data?.stops;
  const stop =
    selectedStop?.routeId === routeId
      ? stops?.find((item) => item.stopId === selectedStop?.id)
      : undefined;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    const eta = setInterval(() => setRevision((value) => value + 1), 45000);
    return () => {
      clearInterval(timer);
      clearInterval(eta);
    };
  }, []);
  const positions = useMemo(
    () =>
      live.positions.map((position) => ({
        ...position,
        stale: positionIsStale(position, now, live.clockOffset),
      })),
    [live.positions, now, live.clockOffset],
  );
  const markers = useMemo<MapMarker[]>(
    () => [
      ...(stops ?? []).map((item) => ({
        id: "stop-" + item.stopId + item.sequence,
        point: item.location,
        label: item.name,
        kind: "stop" as const,
        selected: stop?.stopId === item.stopId,
        onClick: () => {
          if (routeId) setSelectedStop({ id: item.stopId, routeId });
        },
      })),
      ...positions.map((item) => ({
        id: item.tripId,
        point: item.position,
        label: item.busCode + (item.stale ? " · " + t.stale : ""),
        kind: item.stale ? ("stale" as const) : ("bus" as const),
      })),
    ],
    [stops, stop?.stopId, positions, routeId],
  );

  return (
    <main className="container passenger" id="contenido">
      <header className="page-heading map-heading">
        <h1>{t.map}</h1>
        {routeId && (
          <span className={"connection " + live.status} role="status">
            <i />
            {t[live.status]}
          </span>
        )}
      </header>
      <div className="map-stage">
        <section className="surface map-panel" aria-label={t.map}>
          <Suspense fallback={<Loading />}>
            <TransportMap
              theme={theme}
              geometry={geometry}
              color={route.data?.colorHex}
              markers={markers}
              focusKey={routeId}
            />
          </Suspense>
        </section>
        <aside
          className="surface map-card route-panel"
          aria-labelledby="rutas-mapa"
        >
          <h2 id="rutas-mapa">{t.routes}</h2>
          {!catalog.data && !catalog.error && <Loading />}
          {catalog.error && <Notice error>{catalog.error}</Notice>}
          {catalog.data?.length === 0 && <p>{t.noRoutes}</p>}
          <nav className="route-list" aria-label={t.routes}>
            {catalog.data?.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === routeId}
                onClick={() => setChosen(item.id)}
              >
                <span
                  className="route-code"
                  style={{ borderInlineStartColor: item.colorHex }}
                >
                  {item.code}
                </span>
                <span>
                  {item.name}
                  <small>{item.stopsCount} paradas</small>
                </span>
              </button>
            ))}
          </nav>
          {route.loading && <Loading />}
          {route.error && <Notice error>{route.error}</Notice>}
          {stops && (
            <section className="stop-panel">
              <h2>{t.stops}</h2>
              {stops.length ? (
                <ol className="stop-list">
                  {stops.map((item) => (
                    <li key={item.sequence}>
                      <button
                        type="button"
                        aria-pressed={stop?.stopId === item.stopId}
                        onClick={() =>
                          routeId &&
                          setSelectedStop({ id: item.stopId, routeId })
                        }
                      >
                        {item.name}
                      </button>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted">{t.noStops}</p>
              )}
            </section>
          )}
        </aside>
        <div className="map-info">
          {live.error && <Notice error>{live.error}</Notice>}
          {stop && routeId && (
            <StopArrivals stop={stop} routeId={routeId} revision={revision} />
          )}
          {routeId && (
            <section
              className="surface map-card vehicle-panel"
              aria-labelledby="buses-mapa"
            >
              <h2 id="buses-mapa">{t.buses}</h2>
              {positions.length ? (
                <>
                  <p className="muted vehicle-count">
                    {t.busesWithPosition(positions.length)}
                  </p>
                  <ul className="vehicle-list">
                    {positions.map((item) => (
                      <li key={item.tripId}>
                        <strong>{item.busCode}</strong>
                        <span>
                          {item.stale
                            ? t.stale
                            : item.offRoute
                              ? t.offRoute
                              : t.recentPosition}
                        </span>
                        <small>{date(item.lastPositionAt)}</small>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="muted">{t.noBuses}</p>
              )}
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
