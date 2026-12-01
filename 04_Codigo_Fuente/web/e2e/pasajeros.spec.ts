import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import {
  activePolicy,
  api,
  bearer,
  fictitious,
  login,
  register,
  selectSimulatedRoute,
} from "./fixtures";

test("registra, inicia sesión, recibe un bus y consulta su parada, usa QR y gestiona sus datos", async ({
  page,
  request,
}) => {
  const credentials = fictitious("pasajero");
  const policy = await activePolicy(request);
  const received: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => {
      if (typeof payload !== "string") return;
      const frame = JSON.parse(payload) as { type: string };
      if (
        ["auth.ok", "route.subscribed", "bus.position.updated"].includes(
          frame.type,
        )
      )
        received.push(frame.type);
    });
  });

  await page.goto("/#/registro");
  const consent = page.getByRole("checkbox", {
    name: "Acepto la política de privacidad, versión " + policy + ".",
  });
  await expect(consent).not.toBeChecked();
  await page.getByLabel("Nombre", { exact: true }).fill(credentials.name);
  await page.getByLabel("Correo electrónico").fill(credentials.email);
  await page
    .getByLabel("Contraseña", { exact: true })
    .fill(credentials.password);
  await consent.check();
  const registerResponse = page.waitForResponse(
    (response) => response.url() === api + "/auth/register",
  );
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  const created = await registerResponse;
  expect(created.status()).toBe(201);
  expect(
    (created.request().postDataJSON() as { acceptedPrivacyVersion: string })
      .acceptedPrivacyVersion,
  ).toBe(policy);
  await expect(
    page.getByRole("heading", { name: "Mapa en vivo" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(
    page.getByRole("button", { name: "Iniciar sesión" }),
  ).toBeVisible();

  await login(page, credentials);
  await selectSimulatedRoute(page);
  await expect(
    page.getByRole("status", { name: "" }).filter({ hasText: "En vivo" }),
  ).toBeVisible();
  await expect
    .poll(() => received, { timeout: 15_000 })
    .toContain("bus.position.updated");
  await expect(page.locator(".vehicle-list li").first()).toBeVisible();
  await expect(page.locator(".map-canvas canvas")).toBeVisible();

  const stop = page.locator(".stop-list button").last();
  await expect(stop).toBeVisible();
  const etaResponse = page.waitForResponse(
    (response) => /\/stops\/[^/]+\/eta\?/.test(response.url()) && response.ok(),
  );
  await stop.click();
  const { arrivals } = (await (await etaResponse).json()) as {
    arrivals: { busCode: string; etaSeconds: number }[];
  };
  expect(arrivals).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ busCode: "BUS-01", etaSeconds: expect.any(Number) }),
    ]),
  );
  await expect(
    page.getByRole("heading", { name: "Llegadas estimadas" }),
  ).toBeVisible();
  await expect(
    page.locator(".arrival-panel").getByRole("heading", { level: 2 }),
  ).toHaveText(await stop.innerText());
  await expect(page.locator(".arrivals li").first()).toContainText(/Ahora|\d+ min/);

  await page.getByRole("link", { name: "Mi QR", exact: true }).click();
  await expect(
    page.getByRole("img", { name: /Código QR de abordaje/ }),
  ).toBeVisible();
  await expect(page.getByRole("timer")).toContainText(/\d+ s/);

  await page.getByRole("link", { name: "Mi cuenta", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Consentimientos" }),
  ).toBeVisible();
  await expect(page.locator(".consent-list")).toContainText(policy);
  const downloading = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Descargar mis datos (JSON)" })
    .click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("app-bus-mis-datos.json");
  const path = await download.path();
  if (!path) throw new Error("No se encontró la descarga local.");
  const exported = JSON.parse(await readFile(path, "utf8")) as {
    account: { email: string };
  };
  expect(exported.account.email).toBe(credentials.email);
  await download.delete();

  const remove = page.getByRole("button", {
    name: "Eliminar mi cuenta",
    exact: true,
  });
  await remove.click();
  const dialog = page.getByRole("dialog", { name: "Eliminar mi cuenta" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(remove).toBeFocused();
  await remove.click();
  await dialog.getByLabel("Contraseña actual").fill(credentials.password);
  await dialog.getByRole("checkbox").check();
  await dialog
    .getByRole("button", { name: "Eliminar definitivamente" })
    .click();
  await expect(page.getByText("Tu cuenta fue eliminada.")).toBeVisible();
});

test("avisa de una política nueva aunque el historial conserve la aceptación anterior", async ({
  page,
  request,
}) => {
  const credentials = fictitious("actualizacion");
  await register(request, credentials);
  await page.route("**/api/v1/me/consents", async (route) => {
    const original = await route.fetch();
    const body: unknown = await original.json();
    await route.fulfill({
      response: original,
      json: {
        ...(body as object),
        currentPrivacyPolicyVersion: "siguiente-ficticia",
      },
    });
  });
  await login(page, credentials);
  await page.getByRole("link", { name: "Mi cuenta", exact: true }).click();
  await expect(
    page.getByText(
      /Tu aceptación no corresponde a la versión vigente.*siguiente-ficticia/,
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: /siguiente-ficticia/ }),
  ).not.toBeChecked();
});

test("el navegador puede leer Retry-After y Mi QR respeta la espera", async ({
  page,
  request,
}) => {
  const credentials = fictitious("limite-qr");
  const token = await register(request, credentials);
  let limited = false;
  for (let attempt = 0; attempt < 7 && !limited; attempt++) {
    const response = await request.post(api + "/qr/token", {
      headers: bearer(token),
      data: {},
    });
    expect([201, 429]).toContain(response.status());
    limited = response.status() === 429;
  }
  expect(limited).toBe(true);
  await page.addInitScript((url) => {
    const original = window.fetch;
    window.fetch = async (...args) => {
      const response = await original(...args);
      if (response.url === url && response.status === 429) {
        document.documentElement.dataset.esperaQr =
          response.headers.get("Retry-After") ?? "";
      }
      return response;
    };
  }, api + "/qr/token");
  await page.clock.install();
  await login(page, credentials);
  let requests = 0;
  page.on("request", (request) => {
    if (request.url() === api + "/qr/token") requests++;
  });
  await page.getByRole("link", { name: "Mi QR", exact: true }).click();
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-espera-qr", /^[1-9]\d*$/);
  const seconds = Number(await root.getAttribute("data-espera-qr"));
  expect(seconds).toBeGreaterThan(10);
  await expect(page.getByText(/Próximo intento en \d+ s/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
  await page.clock.fastForward((seconds - 3) * 1000);
  expect(requests).toBe(1);
  await expect(
    page.getByRole("img", { name: /Código QR de abordaje/ }),
  ).toHaveCount(0);
});
