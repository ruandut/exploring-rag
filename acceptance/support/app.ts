// Execution layer for the API: test users and an authenticated REST client.
// Step definitions call these instead of doing HTTP themselves.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import { solveCaptcha } from "./altcha.ts";
import { APP_URL, BACKEND_DIR } from "./env.ts";

export type TestUser = {
  username: string;
  password: string;
  /** Minted by create_test_user, so being signed in skips the captcha's wait (spec 0015). */
  tokens: { access: string; refresh: string };
};

/** A fresh user per scenario, so scenarios never see each other's data. */
export function createTestUser(prefix = "spec", { superuser = false } = {}): TestUser {
  const username = `${prefix}-${randomBytes(4).toString("hex")}`;
  const password = `pw-${randomBytes(8).toString("hex")}`;
  const out = execFileSync(
    "uv",
    [
      "run",
      "python",
      "manage.py",
      "create_test_user",
      username,
      password,
      ...(superuser ? ["--superuser"] : []),
    ],
    { cwd: BACKEND_DIR, stdio: "pipe" },
  ).toString();
  const { access, refresh } = JSON.parse(out.trim().split("\n").at(-1)!);
  return { username, password, tokens: { access, refresh } };
}

/** Run Python inside the Django project (for checks with no HTTP API, e.g. Hatchet crons). */
export function runDjango(code: string): string {
  return execFileSync("uv", ["run", "python", "manage.py", "shell", "--no-imports", "-c", code], {
    cwd: BACKEND_DIR,
    stdio: "pipe",
  })
    .toString()
    .trim();
}

/** Forget rate-limit counters and spent captchas (they live in Django's cache, a Postgres table). */
export function resetRateLimits(): void {
  runDjango("from django.core.cache import cache\ncache.clear()");
}

/** The refresh token's cookie (foundation.tokens(), spec 0017). */
export const REFRESH_COOKIE = { name: "refresh_token", path: "/api/auth/token/" };

export type ApiResponse = { status: number; body: any; text: string };

async function readResponse(res: Response): Promise<ApiResponse> {
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: res.status, body, text };
}

export class ApiClient {
  accessToken: string | null = null;
  refreshToken: string | null = null;

  /** Like a browser's cookie jar, for the one cookie the API sets: keep it, or forget it. */
  private keepCookie(res: Response): void {
    for (const cookie of res.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const [name, value] = pair.split("=");
      if (name === REFRESH_COOKIE.name) this.refreshToken = value.replaceAll('"', "") || null;
    }
  }

  /**
   * POST to one of the two routes that read the refresh token's cookie. They also want the app's
   * header and, when an Origin is sent, one they trust; the options leave these out or fake them.
   */
  private async withCookie(
    path: string,
    { appHeader = true, origin }: { appHeader?: boolean; origin?: string } = {},
  ): Promise<ApiResponse> {
    const res = await fetch(new URL(path, APP_URL), {
      method: "POST",
      headers: {
        ...(this.refreshToken ? { Cookie: `${REFRESH_COOKIE.name}=${this.refreshToken}` } : {}),
        ...(appHeader ? { "X-Requested-With": "XMLHttpRequest" } : {}),
        ...(origin ? { Origin: origin } : {}),
      },
    });
    this.keepCookie(res);
    return readResponse(res);
  }

  refresh = (options?: { appHeader?: boolean; origin?: string }) =>
    this.withCookie("/api/auth/token/refresh/", options);
  signOut = () => this.withCookie("/api/auth/token/logout/");

  /** Be this user: the tokens create_test_user minted, no sign-in request. */
  async login(user: TestUser): Promise<void> {
    this.accessToken = user.tokens.access;
    this.refreshToken = user.tokens.refresh;
  }

  /** POST /api/auth/token/ as a person would: password plus a solved captcha (spec 0015). */
  async askForTokens(user: TestUser, extra: Record<string, unknown> = {}): Promise<ApiResponse> {
    const altcha = await solveCaptcha();
    return this.request("POST", "/api/auth/token/", {
      username: user.username,
      password: user.password,
      altcha,
      ...extra,
    });
  }

  async request(method: string, path: string, body?: unknown): Promise<ApiResponse> {
    const res = await fetch(new URL(path, APP_URL), {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.keepCookie(res);
    return readResponse(res);
  }

  /** Multipart upload of files from acceptance/fixtures. */
  async upload(fileNames: string[], folder?: number): Promise<ApiResponse> {
    const form = new FormData();
    for (const name of fileNames) {
      const path = new URL(`../fixtures/${name}`, import.meta.url);
      form.append("files", new Blob([readFileSync(path)]), name);
    }
    if (folder) form.append("folder", String(folder));
    const res = await fetch(new URL("/api/library/documents/", APP_URL), {
      method: "POST",
      headers: { Authorization: `Bearer ${this.accessToken}` },
      body: form,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, text };
  }

  get = (path: string) => this.request("GET", path);
  put = (path: string, body: unknown) => this.request("PUT", path, body);
  post = (path: string, body: unknown) => this.request("POST", path, body);
  delete = (path: string) => this.request("DELETE", path);
}
