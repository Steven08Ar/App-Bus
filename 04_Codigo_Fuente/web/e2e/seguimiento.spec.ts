import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

const coordinates = [
  [-73.131, 7.117],
  [-73.118, 7.117],
  [-73.118, 7.13],
  [-73.105, 7.13],
];
const routePoints = coordinates.map(([lng, lat]) => ({ lng, lat }));
const stops = routePoints.map((location, index) => ({
  stopId: "p" + index,
  name: [
    "Terminal ficticia",
    "Cruce ficticio",
    "Campus ficticio",
    "Retorno ficticio",
  ][index],
  sequence: index + 1,
  location,
  progress: index / 3,
  distanceFromStartMeters: 1440 * index,
}));
const route = {
  id: "norte",
  name: "Campus de prueba",
  code: "R-FICT-01",
  colorHex: "#b35218",
  stopsCount: 4,
};
const other = {
  id: "sur",
  name: "Circuito de prueba",
  code: "R-FICT-02",
  colorHex: "#305eb4",
  stopsCount: 0,
};
const tokens = {
  accessToken: "acceso-ficticio",
  refreshToken: "refresco-ficticio",
  expiresIn: 900,
};

function position(values: Record<string, unknown> = {}) {
  return {
    tripId: "viaje-ficticio",
    busId: "bus-ficticio",
    busCode: "BUS-01",
    routeId: route.id,
    position: { lng: -73.1271, lat: 7.117 },
    snappedPosition: null,
    routeProgress: 0.1,
    headingDeg: 90,
    lastPositionAt: new Date().toISOString(),
    offRoute: false,
    previousStopId: "p0",
    nextStopId: "p1",
    ...values,
  };
}

async function prepare(
  page: Page,
  { admin = false, legacy = false, stale = false } = {},
) {
  let connected: WebSocketRoute | undefined;
  await page.addInitScript(() =>
    sessionStorage.setItem("app-bus.refresh", "refresco-ficticio"),
  );
  await page.route("**/api/v1/**", async (call) => {
    const url = new URL(call.request().url());
    const path = url.pathname.split("/api/v1")[1];
    const data: Record<string, unknown> = {
      "/auth/refresh": tokens,
      "/me": {
        id: "persona-ficticia",
        name: "Persona ficticia",
        role: admin ? "ADMIN" : "USUARIO",
        email: "persona@ejemplo.invalid",
      },
      "/routes": { items: [route, other], total: 2 },
      "/routes/norte": {
        ...route,
        ...(legacy ? {} : { geometrySource: "ROUTED" }),
        geometry: { type: "LineString", coordinates },
        stops: legacy
          ? stops.map(({ stopId, name, sequence, location }) => ({
              stopId,
              name,
              sequence,
              location,
            }))
          : stops,
      },
      "/routes/sur": {
        ...other,
        geometrySource: "MANUAL",
        geometry: {
          type: "LineString",
          coordinates: [
            [-73.13, 7.124],
            [-73.106, 7.124],
          ],
        },
        stops: [],
      },
      "/buses/live": {
        serverTime: new Date().toISOString(),
        items: [
          position({
            ...(legacy
              ? {
                  routeProgress: null,
                  previousStopId: undefined,
                  nextStopId: undefined,
                  headingDeg: null,
                }
              : {}),
            ...(stale
              ? {
                  lastPositionAt: new Date(Date.now() - 150_000).toISOString(),
                  stale: true,
                }
              : {}),
          }),
        ],
      },
    };
    await call.fulfill({
      status: data[path] ? 200 : 404,
      json: data[path] ?? {},
    });
  });
  await page.routeWebSocket("**/ws", (socket) => {
    socket.onMessage((message) => {
      const { type, data } = JSON.parse(String(message)) as {
        type: string;
        data: unknown;
      };
      if (type === "auth") {
        socket.send(
          JSON.stringify({
            type: "auth.ok",
            data: { serverTime: new Date().toISOString() },
          }),
        );
      }
      if (type === "route.subscribe") {
        connected = socket;
        socket.send(JSON.stringify({ type: "route.subscribed", data }));
      }
    });
  });
  await page.goto(admin ? "/#/admin/seguimiento" : "/#/");
  await expect(page.locator(".connection")).toHaveText("En vivo");
  return (values: Record<string, unknown>) => {
    if (!connected) throw new Error("Falta iniciar la suscripción de la ruta.");
    connected.send(
      JSON.stringify({ type: "bus.position.updated", data: position(values) }),
    );
  };
}

for (const [device, viewport] of [
  ["escritorio", { width: 1440, height: 900 }],
  ["móvil", { width: 390, height: 844 }],
] as const) {
  for (const theme of ["claro", "oscuro"] as const) {
    test(`anima el tramo en ${device} y tema ${theme}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      if (theme === "oscuro") await page.emulateMedia({ colorScheme: "dark" });
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (
          message.type() === "error" &&
          message.text().includes("app-bus-leg")
        )
          errors.push(message.text());
      });
      const advance = await prepare(page);
      const marker = page.locator(".map-pin.bus");
      const first = page.locator(".route-direction").first();
      await expect(marker).toHaveAttribute("data-heading", "90");
      await expect(page.locator(".map-pin.leg-next")).toHaveAttribute(
        "aria-label",
        "Cruce ficticio",
      );
      await expect(
        page.getByText("Próxima parada: Cruce ficticio"),
      ).toBeVisible();
      await expect(page.locator(".route-direction")).toHaveCount(6);
      const initialArrow = await first.evaluate((node) => node.style.transform);
      await expect
        .poll(() => first.evaluate((node) => node.style.transform))
        .not.toBe(initialArrow);

      const fps = page.evaluate(
        () =>
          new Promise<{ fps: number; frames: number; p95: number }>(
            (resolve) => {
              let start = 0;
              let last = 0;
              const deltas: number[] = [];
              function frame(now: number) {
                if (!start) start = now;
                if (last) deltas.push(now - last);
                last = now;
                if (now - start < 3000) requestAnimationFrame(frame);
                else {
                  const sorted = [...deltas].sort((a, b) => a - b);
                  resolve({
                    fps: (1000 * deltas.length) / (now - start),
                    frames: deltas.length,
                    p95: sorted[Math.floor(sorted.length * 0.95)],
                  });
                }
              }
              requestAnimationFrame(frame);
            },
          ),
      );

      advance({
        position: { lng: -73.118, lat: 7.124 },
        routeProgress: 0.52,
        headingDeg: null,
        previousStopId: "p1",
        nextStopId: "p2",
        lastPositionAt: new Date(Date.now() + 2300).toISOString(),
      });
      await expect(page.locator(".map-pin.leg-previous")).toHaveAttribute(
        "aria-label",
        "Cruce ficticio",
      );
      await expect(page.locator(".map-pin.leg-next")).toHaveAttribute(
        "aria-label",
        "Campus ficticio",
      );
      await expect(marker).toHaveAttribute("data-heading", "0");
      const results = await fps;
      expect(results.frames).toBeGreaterThan(0);
      await testInfo.attach("rendimiento", {
        body: JSON.stringify(results),
        contentType: "application/json",
      });
      console.log(
        `${device}, ${theme}: ${results.fps.toFixed(1)} FPS, ${results.frames} cuadros, p95 ${results.p95.toFixed(1)} ms`,
      );
      await page.locator(".map-panel").scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath(`seguimiento-${device}-${theme}.png`),
      });
      expect(errors).toEqual([]);
    });
  }
}

test("el panel calcula el tramo anterior, sigue el bus y devuelve el control al arrastrar", async ({
  page,
}) => {
  const advance = await prepare(page, { admin: true, legacy: true });
  await expect(
    page.getByRole("heading", { name: "Seguimiento" }),
  ).toBeVisible();
  await expect(page.getByText("Próxima parada: Cruce ficticio")).toBeVisible();
  const follow = page.getByRole("button", { name: "Seguir bus BUS-01" });
  await follow.click();
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  const canvas = page.locator(".map-canvas canvas");
  await canvas.scrollIntoViewIfNeeded();
  const bounds = await canvas.boundingBox();
  if (!bounds) throw new Error("El mapa no está visible.");
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width / 2 + 80,
    bounds.y + bounds.height / 2 + 45,
    { steps: 9 },
  );
  await page.mouse.up();
  await expect(follow).toHaveAttribute("aria-pressed", "false");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".route-direction")).toHaveCount(0);
  const nextStop = page.locator(".map-pin.leg-next");
  await expect
    .poll(() =>
      nextStop.evaluate(
        (node) => getComputedStyle(node, "::before").animationName,
      ),
    )
    .toBe("none");
  advance({
    routeProgress: null,
    previousStopId: undefined,
    nextStopId: undefined,
    position: { lng: -73.1115, lat: 7.13 },
    headingDeg: 90,
    lastPositionAt: new Date(Date.now() + 1000).toISOString(),
  });
  await expect(
    page.getByText("Próxima parada: Retorno ficticio"),
  ).toBeVisible();
  const information = page.getByRole("button", { name: "Créditos del mapa" });
  await information.focus();
  await page.keyboard.press("Enter");
  await expect(information).toHaveAttribute("aria-expanded", "true");
  const attribution = page.getByRole("link", {
    name: "© OpenStreetMap contributors",
  });
  await expect(attribution).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(attribution).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(information).toHaveAttribute("aria-expanded", "false");
});

test("una posición antigua permanece quieta y no se puede seguir", async ({
  page,
}) => {
  await prepare(page, { stale: true });
  const marker = page.locator(".map-pin.stale");
  await expect(marker).toHaveAttribute("data-heading", "90");
  await expect(marker).toHaveCSS("background-color", "rgb(96, 107, 120)");
  const transform = await marker.evaluate((node) => node.style.transform);
  const arrow = page.locator(".route-direction").first();
  const initial = await arrow.evaluate((node) => node.style.transform);
  await expect
    .poll(() => arrow.evaluate((node) => node.style.transform))
    .not.toBe(initial);
  expect(await marker.evaluate((node) => node.style.transform)).toBe(transform);
  await expect(
    page.getByRole("button", { name: "Seguir bus BUS-01" }),
  ).toBeDisabled();
});
