import { t } from "./text";

export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly error: string,
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type Query = Record<string, string | number | boolean | undefined>;
export type RequestOptions = {
  method?: string;
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
};

export class ApiClient {
  constructor(
    private readonly origin: string,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
  ) {}

  async request<T>(
    path: string,
    { method = "GET", body, query, signal }: RequestOptions = {},
    accessToken?: string,
  ): Promise<T> {
    const url = new URL("/api/v1" + path, this.origin);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== "")
        url.searchParams.set(key, String(value));
    }
    const headers = new Headers({ Accept: "application/json" });
    if (body !== undefined) headers.set("Content-Type", "application/json");
    if (accessToken) headers.set("Authorization", "Bearer " + accessToken);
    let response: Response;
    try {
      response = await this.fetcher(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
          : AbortSignal.timeout(15000),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ApiError(0, "Network", t.network);
    }
    if (response.status === 204) return undefined as T;
    const value: unknown = await response.json().catch(() => undefined);
    if (response.ok) {
      if (value === undefined)
        throw new ApiError(response.status, "Response", t.invalidResponse);
      return value as T;
    }
    const record =
      value && typeof value === "object"
        ? (value as Record<string, unknown>)
        : {};
    const message = Array.isArray(record.message)
      ? record.message
          .filter((item): item is string => typeof item === "string")
          .join(" · ")
      : typeof record.message === "string"
        ? record.message
        : "";
    const retryAfter = response.headers.get("Retry-After");
    const waitMs =
      retryAfter === null
        ? undefined
        : Number.isFinite(Number(retryAfter))
          ? Number(retryAfter) * 1000
          : Date.parse(retryAfter) - Date.now();
    throw new ApiError(
      response.status,
      typeof record.error === "string" ? record.error : response.statusText,
      message ||
        "No se pudo completar la solicitud (HTTP " + response.status + ").",
      waitMs !== undefined && Number.isFinite(waitMs)
        ? Math.max(0, waitMs)
        : undefined,
    );
  }
}

export const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : t.invalidResponse;
