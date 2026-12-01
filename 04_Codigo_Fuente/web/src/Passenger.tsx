import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { Eta, Route, RouteDetail, RouteStop } from "./contracts";
import { useCatalog, useQuery } from "./hooks";
import { positionIsStale, useLive } from "./live";
import { date, t } from "./text";
import type { Theme } from "./config";
import type { MapMarker } from "./TransportMap";
import {
  busProgress,
  currentLeg,
  measureRoute,
  measureStops,
  sliceRoute,
} from "./routeMotion";
import { session } from "./session";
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

function useRouteGeometries(catalog: Route[] | undefined) {
  const [details, setDetails] = useState<RouteDetail[]>([]);
  useEffect(() => {
    if (!catalog?.length) return;
    const controller = new AbortController();
    const collect = async () => {
      const result: RouteDetail[] = [];
      for (
        let i = 0;
        i < catalog.length && !controller.signal.aborted;
        i += 4
      ) {
        const group = await Promise.allSettled(
          catalog
            .slice(i, i + 4)
            .map(({ id }) =>
              session.request<RouteDetail>("/routes/" + id, {
                signal: controller.signal,
              }),
            ),
        );
        for (const item of group)
          if (item.status === "fulfilled") result.push(item.value);
        if (!controller.signal.aborted) setDetails([...result]);
      }
    };
    void collect();
    return () => controller.abort();
  }, [catalog]);
  return details;
}

export default function Passenger({
  theme,
  embedded = false,
}: {
  theme: Theme;
  embedded?: boolean;
}) {
  const catalog = useCatalog<Route>("/routes");
  const [chosen, setChosen] = useState("");
  const [trackedTrip, setTrackedTrip] = useState<string>();
  const [followingTrip, setFollowingTrip] = useState<string>();
  const stopFollowing = useCallback(() => setFollowingTrip(undefined), []);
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
  const background = useRouteGeometries(catalog.data);
  const otherRoutes = useMemo(
    () =>
      background
        .filter((item) => item.id !== routeId)
        .map((item) => ({ geometry: item.geometry, color: item.colorHex })),
    [background, routeId],
  );
  const live = useLive(routeId);
  const detail = route.data ?? background.find((item) => item.id === routeId);
  const geometry = detail?.geometry;
  const stops = detail?.stops;
  const measure = useMemo(() => geometry && measureRoute(geometry), [geometry]);
  const measuredStops = useMemo(
    () => (measure && stops ? measureStops(measure, stops) : []),
    [measure, stops],
  );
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
  const buses = useMemo(
    () =>
      positions.map((item) => {
        const progress =
          measure && !item.offRoute ? busProgress(measure, item) : undefined;
        return {
          item,
          progress,
          leg:
            progress === undefined || !measuredStops.length
              ? undefined
              : currentLeg(measuredStops, progress, item),
        };
      }),
    [positions, measure, measuredStops],
  );
  const tracked =
    buses.find(({ item }) => item.tripId === trackedTrip) ??
    buses.find(({ item }) => !item.stale) ??
    buses[0];
  const trackedId = tracked?.item.tripId;
  const following =
    !!trackedId && trackedId === followingTrip && !tracked.item.stale;
  const start = tracked?.leg?.start;
  const end = tracked?.leg?.end;
  const displayLeg = useMemo(() => {
    if (!measure || start === undefined || end === undefined) return undefined;
    const line = sliceRoute(measure, start, end);
    return line ? { measure: measureRoute(line), start, end } : undefined;
  }, [measure, start, end]);
  const markers = useMemo<MapMarker[]>(
    () => [
      ...(stops ?? []).map((item) => ({
        id: "stop-" + item.stopId + item.sequence,
        point: item.location,
        label: item.name,
        kind: "stop" as const,
        selected: stop?.stopId === item.stopId,
        legStop:
          item.stopId === tracked?.leg?.next?.id
            ? ("next" as const)
            : item.stopId === tracked?.leg?.previous?.id
              ? ("previous" as const)
              : undefined,
        onClick: () => {
          if (routeId) setSelectedStop({ id: item.stopId, routeId });
        },
      })),
      ...buses.map(({ item, progress }) => ({
        id: item.tripId,
        point: item.position,
        label: item.busCode + (item.stale ? " · " + t.stale : ""),
        kind: item.stale ? ("stale" as const) : ("bus" as const),
        motion: {
          point: item.position,
          route: item.offRoute ? undefined : measure,
          progress,
          heading: Number.isFinite(item.headingDeg)
            ? (item.headingDeg ?? undefined)
            : undefined,
          sampleAt: Date.parse(item.lastPositionAt),
          stale: item.stale,
        },
      })),
    ],
    [stops, stop?.stopId, buses, routeId, tracked?.leg, measure],
  );
  const Root = embedded ? "section" : "main";
  const Title = embedded ? "h2" : "h1";

  return (
    <Root
      className="container passenger"
      id={embedded ? undefined : "contenido"}
    >
      <header className="page-heading map-heading">
        <Title>{t.map}</Title>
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
              otherRoutes={otherRoutes}
              measure={measure}
              leg={displayLeg}
              trackedId={trackedId}
              following={following}
              onInterrupt={stopFollowing}
              color={detail?.colorHex}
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
                onClick={() => {
                  if (routeId === item.id) return;
                  setChosen(item.id);
                  setTrackedTrip(undefined);
                  stopFollowing();
                }}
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
          {route.loading && !detail && <Loading />}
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
                    {buses.map(({ item, leg }) => (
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
                        {leg?.next && (
                          <span className="next-stop">
                            {t.upcomingStop(leg.next.name)}
                          </span>
                        )}
                        <button
                          type="button"
                          className="track-bus"
                          aria-label={t.followBus(item.busCode)}
                          aria-pressed={following && trackedId === item.tripId}
                          disabled={item.stale}
                          onClick={() => {
                            setTrackedTrip(item.tripId);
                            setFollowingTrip((id) =>
                              following && id === item.tripId
                                ? undefined
                                : item.tripId,
                            );
                          }}
                        >
                          {following && trackedId === item.tripId
                            ? t.stopFollowing
                            : t.follow}
                        </button>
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
    </Root>
  );
}
