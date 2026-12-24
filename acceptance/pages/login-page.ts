// Page objects: the only place that knows how the UI is built (labels, roles, URLs).
// Prefer accessible locators (getByRole / getByLabel) — they double as an a11y check.
import type { Page } from "playwright";

import { REFRESH_COOKIE, type TestUser } from "../support/app.ts";
import { APP_URL } from "../support/env.ts";

export class LoginPage {
  page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  get form() {
    return this.page.getByRole("form", { name: "Sign in" });
  }

  /** The submit button: named "Checking you're human…" until the captcha is solved. */
  get signInButton() {
    return this.form.getByRole("button", { name: "Sign in", exact: true });
  }

  /** Fill the form and press Sign in; the click waits for the captcha to be solved (~3.5 s). */
  async submit(username: string, password: string): Promise<void> {
    await this.form.getByLabel("Username").fill(username);
    await this.form.getByLabel("Password").fill(password);
    await this.signInButton.click();
  }

  /**
   * Sign in through the form (opening it unless it's already shown, so a retry after a wrong
   * password uses the renewed captcha). Returns once on Chat, or at the second step for 2FA.
   */
  async signIn(user: TestUser): Promise<void> {
    if (!this.page.url().endsWith("/login")) await this.page.goto(`${APP_URL}/login`);
    await this.submit(user.username, user.password);
    await Promise.race([
      this.page.waitForURL("**/chat"),
      this.page.getByRole("form", { name: "Second step" }).waitFor(),
    ]);
  }

  /**
   * Be signed in without the form: put the user's refresh token in the browser's cookie jar, as
   * the API's Set-Cookie would. Scenarios about signing in use `signIn`; the rest skip the
   * captcha's wait and the per-IP sign-in limit this way (spec 0015).
   */
  async useTokens(user: TestUser): Promise<void> {
    await this.page.context().addCookies([
      {
        ...REFRESH_COOKIE,
        value: user.tokens.refresh,
        domain: new URL(APP_URL).hostname,
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    await this.page.goto(`${APP_URL}/chat`);
    await this.page.getByRole("heading", { level: 1, name: "Chat" }).waitFor();
  }

  get codeInput() {
    return this.page.getByRole("form", { name: "Second step" }).getByLabel(/code/i);
  }

  async enterCode(code: string): Promise<void> {
    await this.codeInput.fill(code);
    await this.page.getByRole("button", { name: "Verify" }).click();
  }
}
