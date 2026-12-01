import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const api = "http://localhost:3001/api/v1";
type Credentials = { email: string; password: string };

export function fictitious(label: string) {
  const id = randomUUID();
  return {
    name: "Persona ficticia " + label,
    email: label + "-" + id + "@ejemplo.invalid",
    password: randomUUID(),
  };
}

export function requiredEnv(key: string) {
  const value = process.env[key];
  if (!value)
    throw new Error("Configura " + key + " en el entorno de pruebas.");
  return value;
}

export async function activePolicy(request: APIRequestContext) {
  const response = await request.get(api + "/privacy/policy-version");
  expect(response.status()).toBe(200);
  return ((await response.json()) as { currentPrivacyPolicyVersion: string })
    .currentPrivacyPolicyVersion;
}

export async function register(
  request: APIRequestContext,
  credentials: ReturnType<typeof fictitious>,
) {
  const acceptedPrivacyVersion = await activePolicy(request);
  const response = await request.post(api + "/auth/register", {
    data: { ...credentials, acceptedPrivacyVersion },
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { accessToken: string }).accessToken;
}

export async function loginApi(request: APIRequestContext, data: Credentials) {
  const response = await request.post(api + "/auth/login", { data });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { accessToken: string }).accessToken;
}

export async function login(page: Page, { email, password }: Credentials) {
  await page.goto("/#/ingresar");
  await page.getByLabel("Correo electrónico").fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(
    page.getByRole("button", { name: "Cerrar sesión" }),
  ).toBeVisible();
}

export const bearer = (token: string) => ({ Authorization: "Bearer " + token });

export async function selectSimulatedRoute(page: Page) {
  await page.getByRole("button", { name: /R-FICT-01/ }).click();
}

export async function seedBoarding(request: APIRequestContext) {
  const passengerToken = await register(request, fictitious("abordaje"));
  const response = await request.post(api + "/qr/token", {
    headers: bearer(passengerToken),
    data: {},
  });
  expect(response.status()).toBe(201);
  const { qrToken } = (await response.json()) as { qrToken: string };
  const driverToken = await loginApi(request, {
    email: "bus-tst-001@ejemplo.invalid",
    password: requiredEnv("SEMBRAR_CLAVE_BUS"),
  });
  const headers = bearer(driverToken);
  const activeResponse = await request.get(api + "/trips/active", { headers });
  expect(activeResponse.status()).toBe(200);
  const { activeTrip } = (await activeResponse.json()) as {
    activeTrip: { id: string } | null;
  };
  if (!activeTrip)
    throw new Error("Inicia la simulación para crear un abordaje de prueba.");
  const scannedAt = new Date().toISOString();
  const boarding = await request.post(api + "/boardings/batch", {
    headers,
    data: {
      items: [
        {
          clientEventId: randomUUID(),
          tripId: activeTrip.id,
          qrToken,
          scannedAt,
          wasOffline: false,
        },
      ],
    },
  });
  expect(boarding.status()).toBe(200);
  expect(((await boarding.json()) as { accepted: number }).accepted).toBe(1);
  return activeTrip.id;
}
