import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fictitious, login, register, requiredEnv, selectSimulatedRoute } from "./fixtures";

async function accessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({
      id,
      selectores: nodes.map(({ target }) => target),
    })),
  ).toEqual([]);
}

for (const [name, viewport] of [
  ["escritorio", { width: 1440, height: 900 }],
  ["movil", { width: 390, height: 844 }],
] as const) {
  test(
    "mapa y acceso en " + name + ", claro y oscuro, con foco y contraste",
    async ({ page, request }, testInfo) => {
      const errors: Error[] = [];
      page.on("pageerror", (error) => errors.push(error));
      await page.setViewportSize(viewport);
      const credentials = fictitious(name);
      await register(request, credentials);
      await page.goto("/#/registro");
      await expect(
        page.getByRole("checkbox", { name: /Acepto la política/ }),
      ).toBeVisible();
      await page.keyboard.press("Tab");
      const jump = page.getByRole("link", { name: "Saltar al contenido" });
      await expect(jump).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("main")).toBeFocused();
      await accessibility(page);

      await login(page, credentials);
      await selectSimulatedRoute(page);
      await expect
        .poll(() => page.workers().some((worker) =>
          worker.url().includes("maplibre-gl-worker"),
        ))
        .toBe(true);
      await expect(page.locator(".vehicle-list li").first()).toBeVisible();
      await expect(page.locator(".map-canvas canvas")).toBeVisible();
      const stops = page.locator(".map-canvas .map-pin.stop");
      await expect(stops).toHaveCount(7);
      for (const stop of await stops.all())
        await expect(stop).toHaveCSS("position", "absolute");
      const credits = page.getByRole("button", { name: "Créditos del mapa" });
      await expect(credits).toBeVisible();
      await credits.click();
      await expect(
        page.getByRole("link", { name: "© OpenStreetMap contributors" }),
      ).toBeVisible();
      await credits.click();
      const overflow = () =>
        page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
      expect(await overflow()).toBe(false);
      await accessibility(page);
      const capture = async (theme: "claro" | "oscuro") => {
        if (name === "movil") {
          await page.screenshot({ path: testInfo.outputPath(`inicio-movil-${theme}.png`) });
          await page.locator(".map-panel").scrollIntoViewIfNeeded();
        }
        await page.screenshot({ path: testInfo.outputPath(`mapa-${name}-${theme}.png`) });
      };
      await capture("claro");

      await page.getByRole("button", { name: "Modo oscuro" }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      expect(await overflow()).toBe(false);
      await accessibility(page);
      await capture("oscuro");
      expect(errors).toEqual([]);
    },
  );
}

test("tabla administrativa y foco al cerrar un diálogo", async ({
  page,
}, testInfo) => {
  await login(page, {
    email: requiredEnv("SEED_ADMIN_EMAIL"),
    password: requiredEnv("SEED_ADMIN_PASSWORD"),
  });
  await page.goto("/#/admin");
  await expect(page.getByRole("table", { name: "Usuarios" })).toBeVisible();
  await accessibility(page);
  const create = page.getByRole("button", { name: "Crear usuario" });
  await create.focus();
  await page.keyboard.press("Enter");
  const editor = page.getByRole("dialog", { name: "Crear usuario" });
  await expect(editor).toBeVisible();
  expect(
    await editor.evaluate((element) =>
      element.contains(document.activeElement),
    ),
  ).toBe(true);
  await accessibility(page);
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(create).toBeFocused();

  await page.getByRole("link", { name: "Paradas", exact: true }).click();
  await expect(page.getByRole("table", { name: "Paradas" })).toBeVisible();
  await page.getByRole("button", { name: "Modo oscuro" }).click();
  await accessibility(page);
  await page.screenshot({
    path: testInfo.outputPath("panel-paradas-oscuro.png"),
    fullPage: true,
    animations: "disabled",
  });
});
