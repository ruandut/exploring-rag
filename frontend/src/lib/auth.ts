// Signing in and out, and the two sign-in tokens (spec 0017):
// - The refresh token (7 days) is in an HttpOnly cookie. Scripts, ours included, can't read it, so
//   a compromised package can't carry it off. The browser sends it to /api/auth/token/ only.
// - The access token (15 minutes) is in this module's memory and dies with the page. It travels as
//   a header, which other sites can't make a browser add, unlike a cookie (CSRF).
// So every page load starts by trading the cookie for an access token: ensureSession().

import type { KeyOptions } from "./webauthn";

let accessToken: string | null = null;
let renewal: ReturnType<typeof setTimeout> | undefined;
const tokenListeners = new Set<(token: string) => void>();
const endListeners = new Set<() => void>();

// Until spec 0017 both tokens were kept here.
localStorage.removeItem("rag.access");
localStorage.removeItem("rag.refresh");

export function getAccessToken(): string | null {
  return accessToken;
}

/** Called with every new access token: the websocket has to show it to stay open. */
export function onNewToken(listener: (token: string) => void) {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

/** Called when the session is over: signed out in this tab or another, or ended by the server. */
export function onSessionEnd(listener: () => void) {
  endListeners.add(listener);
  return () => {
    endListeners.delete(listener);
  };
}

function keepToken(token: string) {
  accessToken = token;
  // Renew a minute early. The lifetime comes from the token itself rather than from comparing its
  // expiry with this computer's clock, which may be wrong.
  const { exp, iat } = JSON.parse(
    atob(token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")),
  ) as { exp: number; iat: number };
  clearTimeout(renewal);
  // A failed renewal isn't the end: the next request or the websocket closing tries again.
  renewal = setTimeout(() => void refreshAccessToken().catch(() => {}), (exp - iat - 60) * 1000);
  tokenListeners.forEach((l) => l(token));
}

function endSession() {
  accessToken = null;
  clearTimeout(renewal);
  endListeners.forEach((l) => l());
}

// Tells the other tabs. It only ever carries "signed-out", never a token.
const tabs = new BroadcastChannel("rag-auth");
tabs.onmessage = endSession;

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
    | { access: string }
    | { mfa_required: true; mfa_token: string; methods: string[] };
  if ("mfa_required" in body) return { mfaToken: body.mfa_token, methods: body.methods };
  keepToken(body.access);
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
  const body = { mfa_token: mfaToken, ...proof };
  keepToken((await secondStep<{ access: string }>("/api/auth/mfa/login/", body)).access);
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

/** Whether you're signed in couldn't be found out: no connection, a server error, a rate limit. */
export class SessionCheckError extends Error {}

/** POST to one of the two routes that read the refresh token's cookie. */
async function postWithCookie(path: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      // A page on another site can't send this header without our permission (CORS), so the API
      // knows the request is ours and not a forged one (CSRF).
      headers: { "X-Requested-With": "XMLHttpRequest" },
      // Let it finish if the page is reloaded meanwhile. The server replaces the token either way,
      // and the browser would be left holding the old one if the answer were thrown away.
      keepalive: true,
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new SessionCheckError("RAG Lab can't be reached. Check your connection.");
  }
  if (res.ok || res.status === 401) return res;
  throw new SessionCheckError(
    res.status === 429
      ? "Too many requests. Wait a minute."
      : `RAG Lab had a problem (error ${res.status}).`,
  );
}

/**
 * One tab at a time. Refreshing replaces the cookie, and a tab still sending the old one looks like
 * a thief using a copy. Browsers offer locks only on https and localhost; over plain http on a LAN
 * the server's 10-second grace and the retry below cover it.
 */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request("rag-auth", work) : work();
}

async function requestAccessToken(): Promise<string | null> {
  let res = await postWithCookie("/api/auth/token/refresh/");
  if (res.status === 401) {
    const { code } = (await res.json().catch(() => ({}))) as { code?: string };
    if (code !== "token_rotated") return null;
    // Another tab, or this page before a reload, just refreshed: its new cookie is on the way.
    await new Promise((resolve) => setTimeout(resolve, 500));
    res = await postWithCookie("/api/auth/token/refresh/");
  }
  return res.ok ? ((await res.json()) as { access: string }).access : null;
}

// Calls made at the same time share one request.
let refreshing: Promise<string | null> | null = null;

/**
 * A new access token, or null when the session is over. Only a 401 means that: anything else throws
 * a SessionCheckError, because an outage says nothing about whether you're signed in.
 */
export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= inTurn(requestAccessToken)
    .then((token) => {
      if (token) keepToken(token);
      else endSession();
      return token;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** Whether you're signed in. Costs a request only when this page has no access token yet. */
export async function ensureSession(): Promise<boolean> {
  return accessToken !== null || (await refreshAccessToken()) !== null;
}

/**
 * Ends the session on the server, then in every tab. Throws if the server didn't hear it: scripts
 * can't delete the cookie, so pretending would sign you straight back in on the next page load.
 */
export async function signOut(): Promise<void> {
  await refreshing?.catch(() => null); // so the token being signed out is the newest one
  await inTurn(() => postWithCookie("/api/auth/token/logout/"));
  tabs.postMessage("signed-out");
  endSession();
}
