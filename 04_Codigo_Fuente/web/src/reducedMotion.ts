import { useSyncExternalStore } from "react";

const preference = "(prefers-reduced-motion: reduce)";
const snapshot = () => window.matchMedia?.(preference)?.matches ?? false;

function subscribe(onChange: () => void) {
  const media = window.matchMedia?.(preference);
  media?.addEventListener("change", onChange);
  return () => media?.removeEventListener("change", onChange);
}

export function useReducedMotion() {
  return useSyncExternalStore(subscribe, snapshot);
}
