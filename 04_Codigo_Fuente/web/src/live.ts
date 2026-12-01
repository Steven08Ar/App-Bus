import { useEffect, useState } from "react";
import { errorText } from "./api";
import { apiOrigin, socketUrl, staleAfterMs } from "./config";
import type { Live, Position } from "./contracts";
import { session } from "./session";

type Status = "waiting" | "live" | "reconnect";
type LiveState = {
  routeId: string;
  positions: Position[];
  status: Status;
  error?: string;
  clockOffset: number;
};
type Frame = { type: string; data?: Record<string, unknown> };

function isPosition(data: unknown): data is Position {
  if (!data || typeof data !== "object") return false;
  const p = data as Partial<Position>;
  return (
    typeof p.tripId === "string" &&
    typeof p.busId === "string" &&
    typeof p.busCode === "string" &&
    typeof p.routeId === "string" &&
    typeof p.lastPositionAt === "string" &&
    !!p.position &&
    Number.isFinite(p.position.lat) &&
    Number.isFinite(p.position.lng)
  );
}

export function positionIsStale(
  position: Position,
  now: number,
  clockOffset: number,
) {
  return (
    !!position.stale ||
    now + clockOffset - Date.parse(position.lastPositionAt) > staleAfterMs
  );
}

export function useLive(routeId: string | undefined) {
  const [state, set] = useState<LiveState>({
    routeId: "",
    positions: [],
    status: "waiting",
    clockOffset: 0,
  });
  useEffect(() => {
    if (!routeId) return;
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout>;
    let heartbeat: ReturnType<typeof setInterval>;
    let sentToken: string | undefined;
    let authenticated = false;
    let attempts = 0;
    let changes = 0;
    let currentSnapshot: AbortController | undefined;
    const lifetime = new AbortController();
    const positions = new Map<string, Position>();
    let clockOffset = 0;
    let status: Status = "waiting";
    let error: string | undefined;

    const publish = () => {
      if (!lifetime.signal.aborted)
        set({
          routeId,
          positions: [...positions.values()],
          clockOffset,
          status,
          error,
        });
    };
    const clock = (value: unknown) => {
      if (typeof value === "string" && Number.isFinite(Date.parse(value)))
        clockOffset = Date.parse(value) - Date.now();
    };
    const snapshot = () => {
      currentSnapshot?.abort();
      const controller = new AbortController();
      currentSnapshot = controller;
      const version = changes;
      session
        .request<Live>("/buses/live", {
          query: { routeId },
          signal: controller.signal,
        })
        .then((result) => {
          if (controller.signal.aborted || lifetime.signal.aborted) return;
          clock(result.serverTime);
          if (version === changes) {
            positions.clear();
            result.items
              .filter(isPosition)
              .forEach((item) => positions.set(item.tripId, item));
          }
          error = undefined;
          publish();
        })
        .catch((reason: unknown) => {
          if (!controller.signal.aborted && !lifetime.signal.aborted) {
            error = errorText(reason);
            publish();
          }
        });
    };
    const send = (type: string, data: Record<string, unknown>) => {
      if (socket?.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type, data }));
    };
    const unsubscribe = session.subscribe(() => {
      const next = session.accessToken();
      if (authenticated && next && next !== sentToken) {
        sentToken = next;
        send("auth.refresh", { accessToken: next });
      }
    });
    const connect = () => {
      if (lifetime.signal.aborted) return;
      authenticated = false;
      const client = new WebSocket(socketUrl(apiOrigin));
      socket = client;
      client.onopen = () => {
        sentToken = session.accessToken();
        if (!sentToken) {
          client.close();
          return;
        }
        send("auth", { accessToken: sentToken });
      };
      client.onmessage = (event: MessageEvent<unknown>) => {
        if (typeof event.data !== "string" || lifetime.signal.aborted) return;
        let frame: Frame;
        try {
          frame = JSON.parse(event.data) as Frame;
        } catch {
          return;
        }
        if (!frame?.data) return;
        if (frame.type === "auth.ok") {
          clock(frame.data.serverTime);
          if (!authenticated) {
            authenticated = true;
            send("route.subscribe", { routeId });
            heartbeat = setInterval(
              () => send("ping", { ts: Date.now() }),
              25000,
            );
            const latest = session.accessToken();
            if (latest && latest !== sentToken) {
              sentToken = latest;
              send("auth.refresh", { accessToken: latest });
            }
          }
        } else if (
          frame.type === "route.subscribed" &&
          frame.data.routeId === routeId
        ) {
          status = "live";
          attempts = 0;
          snapshot();
        } else if (
          frame.type === "bus.position.updated" &&
          isPosition(frame.data) &&
          frame.data.routeId === routeId
        ) {
          const old = positions.get(frame.data.tripId);
          if (
            !old ||
            Date.parse(frame.data.lastPositionAt) >=
              Date.parse(old.lastPositionAt)
          ) {
            positions.set(frame.data.tripId, { ...frame.data, stale: false });
            changes++;
          }
        } else if (
          frame.type === "trip.ended" &&
          typeof frame.data.tripId === "string" &&
          frame.data.routeId === routeId
        ) {
          positions.delete(frame.data.tripId);
          changes++;
        } else if (frame.type === "pong" && "serverTime" in frame.data) {
          clock(frame.data.serverTime);
        }
        publish();
      };
      client.onclose = (event) => {
        clearInterval(heartbeat);
        if (lifetime.signal.aborted) return;
        status = "reconnect";
        publish();
        const reconnect = () => {
          if (!lifetime.signal.aborted)
            retry = setTimeout(
              connect,
              Math.min(15000, 1000 * 2 ** Math.min(attempts++, 4)),
            );
        };
        if (event.code === 4001 && attempts === 0)
          void session.refresh().then(reconnect, reconnect);
        else reconnect();
      };
    };
    publish();
    snapshot();
    void (session.accessToken() ? Promise.resolve() : session.refresh()).then(
      connect,
      connect,
    );
    const poll = setInterval(snapshot, 45000);
    return () => {
      lifetime.abort();
      unsubscribe();
      currentSnapshot?.abort();
      clearInterval(poll);
      clearInterval(heartbeat);
      clearTimeout(retry);
      if (authenticated) send("route.unsubscribe", { routeId });
      socket?.close();
    };
  }, [routeId]);
  return state.routeId === routeId
    ? state
    : {
        positions: [],
        status: "waiting" as const,
        clockOffset: 0,
        error: undefined,
      };
}
