// JWT storage + refresh. Tokens live in localStorage to keep the learning setup simple;
// see System Design → Security notes for the trade-off vs httpOnly cookies.

import type { KeyOptions } from "./webauthn";

const ACCESS_KEY = "rag.access";
const REFRESH_KEY = "rag.refresh";

export type Tokens = { access: string; refresh: string };

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY);
}

export function isLoggedIn(): boolean {
  return localStorage.getItem(REFRESH_KEY) !== null;
}

function storeTokens(tokens: Partial<Tokens>) {
  if (tokens.access) localStorage.setItem(ACCESS_KEY, tokens.access);
  if (tokens.refresh) localStorage.setItem(REFRESH_KEY, tokens.refresh);
}

export function clearTokens() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

/** Someone with two-factor sign-in owes a second step before they get tokens (spec 0015). */
export type SecondStep = {
  mfaToken: string;
  /** What they've set up: "totp" (an authenticator app), "webauthn" (keys), "recovery_codes". */
  methods: string[];
};

/**
 * `altcha` is the solved captcha payload (components/altcha.tsx). Resolves to null once signed
 * in, or to the second step for someone with 2FA (finish it with `finishLogin`).
 */
export async function login(
  username: string,
  password: string,
  altcha: string,
): Promise<SecondStep | null> {
  const res = await fetch("/api/auth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, altcha }),
  });
  if (!res.ok) throw new Error(await loginError(res));
  const body = (await res.json()) as
    | Tokens
    | { mfa_required: true; mfa_token: string; methods: string[] };
  if ("mfa_required" in body) return { mfaToken: body.mfa_token, methods: body.methods };
  storeTokens(body);
  return null;
}

/** Why a second step failed. "expired": start again with the password. "locked": wait. */
export class SecondStepError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

async function secondStep<T>(path: string, body: object): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as
    | (T & { detail?: string; code?: string })
    | null;
  if (!res.ok)
    throw new SecondStepError(
      data?.detail ?? (res.status === 429 ? "Too many tries. Wait a minute." : "Sign in failed"),
      data?.code ?? "invalid",
    );
  return data as T;
}

/** Options for the browser to ask one of the person's security keys to sign in. */
export const loginKeyOptions = (mfaToken: string) =>
  secondStep<KeyOptions>("/api/auth/mfa/login/key-options/", { mfa_token: mfaToken });

/** Finishes signing in with a code (from the app, or a recovery code) or a key's answer. */
export async function finishLogin(
  mfaToken: string,
  proof: { code: string } | { credential: object },
): Promise<void> {
  storeTokens(await secondStep<Tokens>("/api/auth/mfa/login/", { mfa_token: mfaToken, ...proof }));
}

async function loginError(res: Response): Promise<string> {
  if (res.status === 401) return "Wrong username or password";
  const body = (await res.json().catch(() => null)) as {
    altcha?: string[];
    detail?: string;
  } | null;
  // 400 is the captcha's verdict; 429 a rate limit, whose detail says how long to wait.
  return body?.altcha?.[0] ?? body?.detail ?? "Login failed";
}

// Concurrent 401s share one refresh request instead of racing (refresh tokens rotate).
let refreshing: Promise<string | null> | null = null;

export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= (async () => {
    const refresh = localStorage.getItem(REFRESH_KEY);
    if (!refresh) return null;
    const res = await fetch("/api/auth/token/refresh/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh }),
    });
    if (!res.ok) {
      clearTokens();
      return null;
    }
    const tokens = (await res.json()) as Partial<Tokens>;
    storeTokens(tokens);
    return tokens.access ?? null;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}
