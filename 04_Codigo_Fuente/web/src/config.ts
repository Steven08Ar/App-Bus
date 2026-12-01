export const apiOrigin =
  import.meta.env.VITE_API_ORIGIN ||
  (import.meta.env.DEV ? "http://localhost:3001" : window.location.origin);
export const policyVersion =
  import.meta.env.VITE_PRIVACY_POLICY_VERSION || "0.1.0-borrador";
export const staleAfterMs =
  (Number(import.meta.env.VITE_TELEMETRY_STALE_SECONDS) || 120) * 1000;
export type Theme = "light" | "dark";

export function styleUrl(theme: Theme) {
  const pattern =
    import.meta.env.VITE_MAP_STYLE_URL ||
    (import.meta.env.DEV ? "http://localhost:8080/estilos/{theme}.json" : "");
  return pattern.replace("{theme}", theme === "light" ? "claro" : "oscuro");
}

export function socketUrl(origin: string) {
  const url = new URL("/ws", origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}
