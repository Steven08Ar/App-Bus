import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClient } from "./api";
import { Session, refreshKey } from "./session";

const user = {
  id: "ficticio",
  name: "Persona ficticia",
  email: "pasajero@ejemplo.invalid",
  role: "USUARIO",
  isActive: true,
};
const pair = (tag: string) => ({
  accessToken: "acceso-" + tag,
  refreshToken: "refresco-" + tag,
  expiresIn: 900,
});
const newSession = (fetcher: typeof fetch) =>
  new Session(
    new ApiClient("http://localhost:3001", fetcher),
    window.sessionStorage,
  );
afterEach(() => window.sessionStorage.clear());

describe("Sesión", () => {
  it("conserva solo el token de refresco en sessionStorage y restaura el perfil", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...pair("1"), user }));
    const first = newSession(fetcher);
    await first.authenticate("login", {
      email: user.email,
      password: "ficticia",
    });
    expect(first.accessToken()).toBe("acceso-1");
    expect(window.sessionStorage.getItem(refreshKey)).toBe("refresco-1");
    expect(window.sessionStorage.length).toBe(1);
    expect(window.localStorage.getItem(refreshKey)).toBeNull();
    const restored = newSession(
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json(pair("2")))
        .mockResolvedValueOnce(Response.json(user)),
    );
    await restored.restore();
    expect(restored.getSnapshot()).toMatchObject({ phase: "ready", user });
    first.clear();
    restored.clear();
  });

  it("agrupa renovaciones concurrentes y revoca el último token al salir", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...pair("1"), user }))
      .mockResolvedValueOnce(Response.json(pair("2")))
      .mockResolvedValueOnce(Response.json({ revoked: true }));
    const session = newSession(fetcher);
    await session.authenticate("login", {
      email: user.email,
      password: "ficticia",
    });
    expect(await Promise.all([session.refresh(), session.refresh()])).toEqual([
      "acceso-2",
      "acceso-2",
    ]);
    await session.logout();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toEqual({
      refreshToken: "refresco-2",
      allSessions: false,
    });
    expect(session.getSnapshot().phase).toBe("anonymous");
    expect(session.accessToken()).toBeUndefined();
    expect(window.sessionStorage.getItem(refreshKey)).toBeNull();
  });

  it("limpia una sesión revocada al restaurarla", async () => {
    window.sessionStorage.setItem(refreshKey, "refresco-ficticio");
    const session = newSession(
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json({}, { status: 401 })),
    );
    await session.restore();
    expect(session.getSnapshot().phase).toBe("anonymous");
    expect(window.sessionStorage.getItem(refreshKey)).toBeNull();
  });
});
