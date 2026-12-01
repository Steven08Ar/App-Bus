import { expect, test } from "@playwright/test";

test("privacidad y soporte tienen URL directa pública y enlaces en el pie", async ({
  page,
}) => {
  for (const [path, title] of [
    ["/privacidad", "Política de privacidad"],
    ["/soporte", "Soporte"],
  ]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("BORRADOR · Pendiente de revisión humana y legal"),
    ).toBeVisible();
    await expect(page.getByLabel("Contraseña", { exact: true })).toHaveCount(0);
    await expect(
      page
        .getByRole("contentinfo")
        .getByRole("link", { name: "Soporte (borrador)" }),
    ).toHaveAttribute("href", "/soporte");
    await expect(
      page
        .getByRole("contentinfo")
        .getByRole("link", { name: "Política de privacidad (borrador)" }),
    ).toHaveAttribute("href", "/privacidad");
  }
});

for (const busVersion of ["ubicacion-ficticia-v2", undefined]) {
  test(
    "la autorización de ubicación " +
      (busVersion ? "usa su propia versión" : "es opcional"),
    async ({ page }) => {
      await page.addInitScript(() =>
        sessionStorage.setItem("app-bus.refresh", "refresco-ficticio"),
      );
      let accepted: { consentType: string; version: string } | undefined;
      await page.route("**/api/v1/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.slice("/api/v1".length);
        if (path === "/me/consents" && request.method() === "POST") {
          accepted = request.postDataJSON() as {
            consentType: string;
            version: string;
          };
          await route.fulfill({ status: 201, json: accepted });
          return;
        }
        const data: Record<string, unknown> = {
          "/auth/refresh": {
            accessToken: "acceso-ficticio",
            refreshToken: "refresco-ficticio",
            expiresIn: 900,
          },
          "/me": {
            id: "operador-ficticio",
            name: "Operador ficticio",
            role: "BUS",
            email: "operador@ejemplo.invalid",
          },
          "/me/consents": {
            currentPrivacyPolicyVersion: "privacidad-ficticia",
            items: [
              {
                id: "privacidad",
                consentType: "PRIVACY_POLICY",
                version: "privacidad-ficticia",
                acceptedAt: "2026-11-30T12:00:00Z",
                revokedAt: null,
              },
              ...(accepted
                ? [
                    {
                      id: "ubicacion",
                      ...accepted,
                      acceptedAt: "2026-11-30T12:00:00Z",
                      revokedAt: null,
                    },
                  ]
                : []),
            ],
          },
          "/privacy/policy-version": {
            currentPrivacyPolicyVersion: "privacidad-ficticia",
            busLocationConsentVersion: busVersion,
          },
        };
        if (path === "/privacy/policy-version")
          expect(request.headers().authorization).toBeUndefined();
        await route.fulfill({
          status: data[path] ? 200 : 404,
          json: data[path] ?? {},
        });
      });
      await page.goto("/#/cuenta");
      await expect(
        page.getByText(/Política de privacidad · privacidad-ficticia/),
      ).toBeVisible();
      const accept = page.getByRole("checkbox", {
        name: /Autorizo el uso de mi ubicación/,
      });
      if (!busVersion) {
        await expect(accept).toHaveCount(0);
        return;
      }
      await expect(accept).toHaveAccessibleName(new RegExp(busVersion));
      await expect(accept).not.toBeChecked();
      await accept.check();
      await page.getByRole("button", { name: "Registrar aceptación" }).click();
      await expect(
        page.getByText(/Ubicación durante el turno · ubicacion-ficticia-v2/),
      ).toBeVisible();
      expect(accepted).toEqual({
        consentType: "BUS_LOCATION",
        version: busVersion,
      });
    },
  );
}
