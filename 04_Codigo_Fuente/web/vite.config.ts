import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  build: {
    license: { fileName: "licenses.md" },
    rolldownOptions: {
      input: ["index.html", "privacidad/index.html", "soporte/index.html"].map(
        (path) => fileURLToPath(new URL(path, import.meta.url)),
      ),
    },
  },
  server: { host: "localhost", port: 5180, strictPort: true },
  test: {
    environment: "jsdom",
    restoreMocks: true,
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
