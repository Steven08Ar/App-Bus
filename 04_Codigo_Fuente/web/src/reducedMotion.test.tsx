import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useReducedMotion } from "./reducedMotion";

it("reacciona a un cambio de la preferencia mientras el mapa está abierto", () => {
  const media = new EventTarget();
  let matches = false;
  Object.defineProperty(media, "matches", { get: () => matches });
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue(media));
  try {
    const { result, unmount } = renderHook(useReducedMotion);
    expect(result.current).toBe(false);
    act(() => {
      matches = true;
      media.dispatchEvent(new Event("change"));
    });
    expect(result.current).toBe(true);
    unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});
