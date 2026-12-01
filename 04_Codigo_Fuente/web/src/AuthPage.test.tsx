import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AuthPage from "./AuthPage";
import { policyVersion } from "./config";
import { session } from "./session";
import { t } from "./text";

afterEach(cleanup);

it("requiere aceptar el borrador y envía exactamente la versión mostrada", async () => {
  const authenticate = vi
    .spyOn(session, "authenticate")
    .mockResolvedValue(undefined);
  render(<AuthPage registration />);
  const accept = screen.getByRole<HTMLInputElement>("checkbox");
  expect(accept.checked).toBe(false);
  expect(
    screen.getByRole("link", { name: /Política de privacidad.*borrador/ }),
  ).toBeDefined();
  fireEvent.change(screen.getByLabelText(t.name), {
    target: { value: "Persona ficticia" },
  });
  fireEvent.change(screen.getByLabelText(t.email), {
    target: { value: "cuenta@ejemplo.invalid" },
  });
  fireEvent.change(screen.getByLabelText(t.password), {
    target: { value: "clave-ficticia" },
  });
  const form = screen.getByRole("button", { name: t.register }).closest("form");
  if (!form) throw new Error("El formulario de registro debe estar disponible");
  fireEvent.submit(form);
  expect(authenticate).not.toHaveBeenCalled();
  fireEvent.click(accept);
  fireEvent.submit(form);
  await waitFor(() =>
    expect(authenticate).toHaveBeenCalledWith("register", {
      email: "cuenta@ejemplo.invalid",
      password: "clave-ficticia",
      name: "Persona ficticia",
      acceptedPrivacyVersion: policyVersion,
    }),
  );
});
