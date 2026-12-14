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
    // verified (the form also renders an empty one of the same name). Since django-foundation
    // 0.3.1 the widget holds the challenge for the 3 s minimum before solving, so "verified"
    // means the server will take it: a person clicking Log in right away gets in.
    await this.page.waitForFunction(
      () =>
        [...document.querySelectorAll<HTMLInputElement>('input[name="altcha"]')].some(
          (input) => input.value,
        ),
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
