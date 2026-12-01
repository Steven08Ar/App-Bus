import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import QrPage from "./QrPage";
import { session } from "./session";

vi.mock("qrcode", () => ({
  toDataURL: () => Promise.resolve("data:image/png;base64,ficticio"),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("espera Retry-After y vuelve a emitir cuando caduca el código", async () => {
  vi.useFakeTimers();
  const issuedAt = "2026-11-30T12:00:00.000Z";
  const expiresAt = "2026-11-30T12:00:30.000Z";
  const request = vi
    .spyOn(session, "request")
    .mockRejectedValueOnce(
      new ApiError(429, "Too Many Requests", "Espera.", 12000),
    )
    .mockResolvedValue({
      qrToken: "qr-ficticio",
      ttlSeconds: 30,
      issuedAt,
      expiresAt,
    });

  await act(async () => {
    render(<QrPage />);
  });
  expect(screen.getByRole("alert").textContent).toBe("Espera.");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(11000);
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("img")).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("img")).toBeDefined();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30000);
  });
  expect(request).toHaveBeenCalledTimes(3);
});
