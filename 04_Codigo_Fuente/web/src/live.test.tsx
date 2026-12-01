import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Position } from "./contracts";
import { positionIsStale, useLive } from "./live";
import { session } from "./session";

class FakeSocket {
  static readonly OPEN = 1;
  static latest: FakeSocket;
  readonly readyState = 1;
  onopen?: () => void;
  onmessage?: (event: MessageEvent) => void;
  onclose?: (event: { code: number }) => void;
  frames: unknown[] = [];
  constructor(readonly url: string) {
    FakeSocket.latest = this;
  }
  send(data: string) {
    this.frames.push(JSON.parse(data) as unknown);
  }
  close() {
    this.onclose?.({ code: 1000 });
  }
  receive(type: string, data: unknown) {
    this.onmessage?.(
      new MessageEvent("message", { data: JSON.stringify({ type, data }) }),
    );
  }
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("autentica en la primera trama, suscribe una ruta y renueva sin duplicar la suscripción", async () => {
  vi.stubGlobal("WebSocket", FakeSocket);
  const now = new Date().toISOString();
  const subscribe = vi.spyOn(session, "subscribe");
  const credentials = vi
    .spyOn(session, "accessToken")
    .mockReturnValue("acceso-ficticio");
  vi.spyOn(session, "request").mockResolvedValue({
    serverTime: now,
    items: [],
  });
  const { result, unmount } = renderHook(() => useLive("ruta-ficticia"));
  await waitFor(() => expect(FakeSocket.latest).toBeDefined());
  const socket = FakeSocket.latest;
  expect(socket.url).not.toContain("acceso-ficticio");
  act(() => {
    socket.onopen?.();
    socket.receive("auth.ok", { serverTime: now });
    socket.receive("route.subscribed", { routeId: "ruta-ficticia" });
  });
  expect(socket.frames).toEqual([
    { type: "auth", data: { accessToken: "acceso-ficticio" } },
    { type: "route.subscribe", data: { routeId: "ruta-ficticia" } },
  ]);
  const position: Position = {
    routeId: "ruta-ficticia",
    tripId: "viaje-ficticio",
    busId: "bus-ficticio",
    busCode: "BUS-00",
    position: { lat: 7.12, lng: -73.12 },
    snappedPosition: null,
    routeProgress: null,
    speedMps: null,
    headingDeg: null,
    offRoute: false,
    lastPositionAt: now,
  };
  await act(async () => {
    socket.receive("bus.position.updated", position);
  });
  expect(result.current.positions).toEqual([{ ...position, stale: false }]);
  expect(positionIsStale(position, Date.parse(now) + 121_000, 0)).toBe(true);
  credentials.mockReturnValue("renovado-ficticio");
  act(() => {
    subscribe.mock.calls[0][0]();
    socket.receive("auth.ok", { serverTime: now });
  });
  expect(socket.frames[2]).toEqual({
    type: "auth.refresh",
    data: { accessToken: "renovado-ficticio" },
  });
  expect(socket.frames.length).toBe(3);
  unmount();
  expect(socket.frames[3]).toEqual({
    type: "route.unsubscribe",
    data: { routeId: "ruta-ficticia" },
  });
});
