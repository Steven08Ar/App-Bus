import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { fictitious, login, requiredEnv, seedBoarding } from "./fixtures";

test("administra usuarios, paradas, rutas y su secuencia, y consulta un abordaje", async ({
  page,
  request,
}) => {
  const tripId = await seedBoarding(request);
  const suffix = randomUUID().slice(0, 6);
  const credentials = fictitious("admin-alta");

  await login(page, {
    email: requiredEnv("SEED_ADMIN_EMAIL"),
    password: requiredEnv("SEED_ADMIN_PASSWORD"),
  });
  await page.getByRole("link", { name: "Administración", exact: true }).click();
  const nav = page.getByRole("navigation", { name: "Secciones del panel" });
  await expect(
    page.getByRole("heading", { name: "Usuarios", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Crear usuario" }).click();
  const user = page.getByRole("dialog", { name: "Crear usuario" });
  await user.getByLabel("Nombre", { exact: true }).fill(credentials.name);
  await user.getByLabel("Correo electrónico").fill(credentials.email);
  await user
    .getByLabel("Contraseña", { exact: true })
    .fill(credentials.password);
  await user.getByRole("button", { name: "Guardar", exact: true }).click();
  const userRow = page.getByRole("row").filter({ hasText: credentials.email });
  await expect(userRow).toBeVisible();
  await userRow.getByRole("button", { name: /Editar/ }).click();
  const edit = page.getByRole("dialog", { name: "Editar usuario" });
  await edit.getByRole("checkbox", { name: "Cuenta activa" }).uncheck();
  await edit.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(userRow).toContainText("Inactivo");

  await nav.getByRole("link", { name: "Paradas", exact: true }).click();
  await page.getByRole("button", { name: "Crear parada" }).click();
  const stop = page.getByRole("dialog", { name: "Crear parada" });
  const stopCode = "P-QA-" + suffix;
  await stop.getByLabel("Código", { exact: true }).fill(stopCode);
  await stop
    .getByLabel("Nombre", { exact: true })
    .fill("Parada ficticia " + suffix);
  await stop.getByLabel("Latitud").fill("7.12");
  await stop.getByLabel("Longitud").fill("-73.12");
  await stop.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(stop).toBeHidden();
  await page.getByLabel("Buscar", { exact: true }).fill(stopCode);
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(
    page.getByRole("cell", { name: stopCode, exact: true }),
  ).toBeVisible();

  await nav.getByRole("link", { name: "Rutas", exact: true }).click();
  await page.getByRole("button", { name: "Crear ruta" }).click();
  const route = page.getByRole("dialog", { name: "Crear ruta" });
  const routeCode = "R-QA-" + suffix;
  const routeName = "Ruta ficticia " + suffix;
  await route.getByLabel("Código", { exact: true }).fill(routeCode);
  await route.getByLabel("Nombre", { exact: true }).fill(routeName);
  await route.getByLabel("Importar GeoJSON").setInputFiles({
    name: "trazado-ficticio.geojson",
    mimeType: "application/geo+json",
    buffer: Buffer.from(
      JSON.stringify({
        type: "LineString",
        coordinates: [
          [-73.12, 7.12],
          [-73.13, 7.13],
        ],
      }),
    ),
  });
  await expect(route.getByText("2 vértices")).toBeVisible();
  await route.getByRole("button", { name: "Guardar", exact: true }).click();
  const routeRow = page.getByRole("row").filter({ hasText: routeCode });
  await expect(routeRow).toBeVisible();
  await routeRow.getByRole("button", { name: /Secuencia/ }).click();
  const sequence = page.getByRole("dialog", { name: /Secuencia de paradas/ });
  await sequence.getByRole("button", { name: "Añadir parada" }).click();
  await sequence
    .getByRole("combobox", { name: "Parada 1", exact: true })
    .selectOption({ label: stopCode + " · Parada ficticia " + suffix });
  await sequence.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(sequence).toBeHidden();
  await expect(
    routeRow.getByRole("cell", { name: "1", exact: true }),
  ).toBeVisible();

  await nav.getByRole("link", { name: "Abordajes", exact: true }).click();
  await page.getByLabel("ID de viaje", { exact: true }).fill(tripId);
  await page.getByRole("button", { name: "Aplicar filtros" }).click();
  await expect(
    page.getByRole("row").filter({ hasText: tripId }).first(),
  ).toContainText("BUS-01");
  await expect(
    page.getByRole("columnheader", { name: /nombre|correo|token/i }),
  ).toHaveCount(0);
});
