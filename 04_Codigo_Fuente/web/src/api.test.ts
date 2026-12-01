import { describe, expect, it, vi } from "vitest";
import { ApiClient, ApiError } from "./api";

describe("API HTTP", () => {
  it("codifica filtros y usa el token únicamente en la cabecera", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ items: [] }));
    const api = new ApiClient("http://localhost:3001", fetcher);
    await api.request(
      "/admin/users",
      { query: { q: "Árbol + Norte", isActive: false, omit: undefined } },
      "ficticio",
    );
    const [url, options] = fetcher.mock.calls[0];
    expect(String(url)).toBe(
      "http://localhost:3001/api/v1/admin/users?q=%C3%81rbol+%2B+Norte&isActive=false",
    );
    expect(new Headers(options?.headers).get("Authorization")).toBe(
      "Bearer ficticio",
    );
    expect(options).toMatchObject({ cache: "no-store", credentials: "omit" });
  });

  it("presenta el contrato de errores y respeta Retry-After", async () => {
    const api = new ApiClient(
      "http://localhost:3001",
      vi.fn<typeof fetch>().mockResolvedValue(
        Response.json(
          {
            statusCode: 429,
            error: "Too Many Requests",
            message: ["Espera.", "Reintenta luego."],
          },
          { status: 429, headers: { "Retry-After": "12" } },
        ),
      ),
    );
    await expect(api.request("/qr/token")).rejects.toMatchObject({
      statusCode: 429,
      error: "Too Many Requests",
      message: "Espera. · Reintenta luego.",
      retryAfterMs: 12000,
    });
  });

  it("acepta respuestas 204 y traduce los fallos de conexión", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockRejectedValueOnce(new TypeError());
    const api = new ApiClient("http://localhost:3001", fetcher);
    await expect(
      api.request("/admin/buses/ficticio", { method: "DELETE" }),
    ).resolves.toBeUndefined();
    await expect(api.request("/routes")).rejects.toBeInstanceOf(ApiError);
  });
});
