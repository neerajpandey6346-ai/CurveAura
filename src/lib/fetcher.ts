"use client";

import { useCallback, useEffect, useState } from "react";

/** Calls an API route and returns its JSON, throwing the server's message on failure. */
export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      ...(json !== undefined
        ? { body: JSON.stringify(json), headers: { "content-type": "application/json", ...rest.headers } }
        : {}),
    });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  if (res.status === 401) {
    window.location.assign("/login");
    throw new Error("Please log in.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? "Something went wrong. Please try again.");
  return data as T;
}

/** Loads `url` on mount. `loading` is true until the first result or error. */
export function useApi<T>(url: string | null) {
  const [state, setState] = useState<{ url: string | null; data: T | null; error: string | null }>({
    url: null,
    data: null,
    error: null,
  });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!url) return;
    let live = true;
    api<T>(url).then(
      (data) => live && setState({ url, data, error: null }),
      (err: Error) => live && setState((prev) => ({ url, data: prev.url === url ? prev.data : null, error: err.message })),
    );
    return () => {
      live = false;
    };
  }, [url, version]);

  const current = state.url === url ? state : { data: null, error: null };
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const setData = useCallback(
    (update: (prev: T) => T) =>
      setState((prev) => (prev.data ? { ...prev, data: update(prev.data) } : prev)),
    [],
  );
  return {
    data: current.data,
    error: current.error,
    loading: Boolean(url) && !current.data && !current.error,
    reload,
    setData,
  };
}
