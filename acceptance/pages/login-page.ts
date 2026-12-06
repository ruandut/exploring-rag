// Page objects: the only place that knows how the UI is built (labels, roles, URLs).
// Prefer accessible locators (getByRole / getByLabel) — they double as an a11y check.
import type { Page } from "playwright";

import type { TestUser } from "../support/app.ts";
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
   * Be signed in without the form: store the user's tokens the way the app does (lib/auth.ts).
   * Scenarios about signing in use `signIn`; the rest skip the captcha's wait and the per-IP
   * sign-in limit this way (spec 0015). A static file gives the origin without loading the app.
   */
  async useTokens(user: TestUser): Promise<void> {
    await this.page.goto(`${APP_URL}/favicon.svg`);
    await this.page.evaluate(({ access, refresh }) => {
      localStorage.setItem("rag.access", access);
      localStorage.setItem("rag.refresh", refresh);
    }, user.tokens);
    await this.page.goto(`${APP_URL}/chat`);
    await this.page.waitForURL("**/chat");
  }

  get codeInput() {
    return this.page.getByRole("form", { name: "Second step" }).getByLabel(/code/i);
  }

  async enterCode(code: string): Promise<void> {
    await this.codeInput.fill(code);
    await this.page.getByRole("button", { name: "Verify" }).click();
  }
}
