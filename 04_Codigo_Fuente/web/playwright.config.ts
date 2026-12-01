import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 50_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  outputDir: "./test-results",
  use: {
    ...devices["Desktop Chrome"],
    channel: "chromium",
    baseURL: "http://localhost:5173",
    actionTimeout: 10_000,
    viewport: { width: 1440, height: 900 },
    colorScheme: "light",
    locale: "es-CO",
    timezoneId: "America/Bogota",
  },
});
