import { useEffect, useState, useSyncExternalStore } from "react";
import { errorText, type Query } from "./api";
import type { Page } from "./contracts";
import { session } from "./session";

export const useSession = () =>
  useSyncExternalStore(session.subscribe, session.getSnapshot);

export function useQuery<T>(path: string | null, query?: Query, revision = 0) {
  const encoded = JSON.stringify(query ?? {});
  const key = path + encoded + revision;
  const [state, set] = useState<{ key: string; data?: T; error?: string }>({
    key: "",
  });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    session
      .request<T>(path, {
        query: JSON.parse(encoded) as Query,
        signal: controller.signal,
      })
      .then((data) => {
        if (!controller.signal.aborted) set({ key, data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) set({ key, error: errorText(error) });
      });
    return () => controller.abort();
  }, [path, encoded, key]);
  return state.key === key
    ? { ...state, loading: false }
    : { data: undefined, error: undefined, loading: !!path };
}

export async function allPages<T>(
  path: string,
  query?: Query,
  signal?: AbortSignal,
): Promise<T[]> {
  const items: T[] = [];
  let page = 1;
  for (;;) {
    const result = await session.request<Page<T>>(path, {
      query: { ...query, page, limit: 100 },
      signal,
    });
    items.push(...result.items);
    if (items.length >= result.total || !result.items.length) return items;
    page++;
  }
}

export function useCatalog<T>(path: string, query?: Query) {
  const encoded = JSON.stringify(query ?? {});
  const [state, set] = useState<{ data?: T[]; error?: string }>({});
  useEffect(() => {
    const controller = new AbortController();
    allPages<T>(path, JSON.parse(encoded) as Query, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) set({ data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) set({ error: errorText(error) });
      });
    return () => controller.abort();
  }, [path, encoded]);
  return state;
}

export function useHash() {
  const initial = () => window.location.hash.slice(1) || "/";
  const [path, setPath] = useState(initial);
  useEffect(() => {
    const onChange = () => setPath(initial());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return path;
}
