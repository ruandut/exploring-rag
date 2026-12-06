// The Django admin's login (served by Django on :8000, not through Vite), with
// django-foundation's captcha and "Authentication code" field (spec 0015).
import type { Page } from "playwright";

import { API_URL } from "../support/env.ts";

export class AdminLogin {
  page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async signIn(username: string, password: string, code = ""): Promise<void> {
    await this.page.goto(`${API_URL}/admin/login/`);
    await this.page.getByLabel("Username").fill(username);
    await this.page.getByLabel("Password").fill(password);
    if (code) await this.page.getByLabel("Authentication code").fill(code);
    // django-altcha's widget solves on load and fills its own hidden "altcha" input once it's
    // verified (the form also renders an empty one of the same name).
    await this.page.waitForFunction(
      () =>
        [...document.querySelectorAll<HTMLInputElement>('input[name="altcha"]')].some(
          (input) => input.value,
        ),
      undefined,
      { timeout: 15_000 },
    );
    // django-foundation 0.2.0 bug: the admin's bundled widget (django-altcha, altcha v2) reads
    // `delay` as a wait *before fetching* the challenge, so it shows "Verified" ~2 s after the
    // challenge was issued, and the server refuses anything under 3 s ("That was too quick").
    // Wait out the rest, as a person typing a code would. Remove once foundation fixes it.
    await this.page.waitForFunction(
      () =>
        [...document.querySelectorAll<HTMLInputElement>('input[name="altcha"]')].some((input) => {
          if (!input.value) return false;
          const salt = JSON.parse(atob(input.value)).salt as string;
          const issued = Number(new URLSearchParams(salt.split("?")[1]).get("issued"));
          return Date.now() - issued > 3_300;
        }),
      undefined,
      { timeout: 15_000 },
    );
    await this.page.getByRole("button", { name: "Log in" }).click();
    await this.page.waitForLoadState();
  }

  async isInAdmin(): Promise<boolean> {
    return this.page.getByRole("heading", { name: "Site administration" }).isVisible();
  }
}
