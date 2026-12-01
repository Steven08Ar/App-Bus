import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ApiError } from "../api";
import type { User } from "../contracts";
import { session } from "../session";
import { t } from "../text";
import { parseLineString } from "./CatalogMaps";
import { RotationDialog } from "./Operations";
import { UserEditor } from "./Users";

afterEach(cleanup);
if (!HTMLDialogElement.prototype.showModal) {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      value(this: HTMLDialogElement) {
        this.setAttribute("open", "");
      },
    },
    close: {
      value(this: HTMLDialogElement) {
        this.removeAttribute("open");
      },
    },
  });
}
const admin: User = {
  id: "ficticio",
  role: "ADMIN",
  isActive: true,
  name: "Persona ficticia",
  email: "admin@ejemplo.invalid",
  createdAt: "",
  updatedAt: "",
};

it("muestra el conflicto del último administrador en el editor", async () => {
  vi.spyOn(session, "request").mockRejectedValue(
    new ApiError(
      409,
      "Conflict",
      "No se puede desactivar el último ADMIN activo",
    ),
  );
  render(<UserEditor user={admin} onClose={() => {}} onSaved={() => {}} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Cuenta activa" }));
  fireEvent.click(screen.getByRole("button", { name: t.save }));
  expect((await screen.findByRole("alert")).textContent).toBe(t.lastAdmin);
});

it("pide confirmación explícita antes de revocar la clave de emergencia", async () => {
  const request = vi.spyOn(session, "request").mockResolvedValue({});
  const saved = vi.fn();
  render(<RotationDialog emergency onClose={() => {}} onSaved={saved} />);
  const button = screen.getByRole<HTMLButtonElement>("button", {
    name: "Revocar y generar clave",
  });
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  expect(button.disabled).toBe(false);
  fireEvent.click(button);
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(request).toHaveBeenCalledWith("/admin/qr/keys/rotate", {
    method: "POST",
    body: { emergencyRevokePrevious: true, graceHours: 0 },
  });
});

it("solo importa trazados válidos con al menos dos vértices diferentes", () => {
  const geometry = {
    type: "LineString",
    coordinates: [
      [-73.12, 7.1],
      [-73.11, 7.11],
    ],
  };
  expect(parseLineString({ type: "Feature", geometry })).toEqual(geometry);
  expect(() =>
    parseLineString({
      ...geometry,
      coordinates: [
        [12, 99],
        [11, 7],
      ],
    }),
  ).toThrow();
  expect(() =>
    parseLineString({
      ...geometry,
      coordinates: [
        [-73.12, 7.1],
        [-73.12, 7.1],
      ],
    }),
  ).toThrow();
});
