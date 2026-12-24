import { getAccessToken, refreshAccessToken } from "./auth";

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(describe(body) ?? `API ${status}`);
    this.status = status;
    this.body = body;
  }
}

/** The first human-readable message in a DRF error body ({detail} or {field: ["…"]}). */
function describe(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  for (const value of Object.values(body as Record<string, unknown>)) {
    const text = Array.isArray(value) ? value[0] : value;
    if (typeof text === "string") return text;
  }
  return null;
}

/** fetch() for /api/* with the access token attached and one transparent refresh on 401. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = (token: string | null) => {
    const headers = new Headers(init.headers);
    // FormData (file uploads) must let the browser set the multipart boundary itself.
    if (!headers.has("Content-Type") && !(init.body instanceof FormData)) {
      headers.set("Content-Type", "application/json");
    }
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(path, { ...init, headers });
  };

  const res = await send(getAccessToken());
  if (res.status !== 401) return res;
  // Null means the session is over, and the layout is already on its way to the sign-in page. If
  // that couldn't be checked this throws, like any request that fails on a bad connection.
  const fresh = await refreshAccessToken();
  return fresh ? send(fresh) : res;
}

/** apiFetch() for JSON: the answer's body, or an ApiError. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, init);
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

export type Me = { id: number; username: string; email: string };
export type Health = { postgres: string; pgvector?: string; redis: string };
