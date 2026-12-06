// Settings → Security: two-factor sign-in (spec 0015).
import type { Locator, Page } from "playwright";

import { APP_URL } from "../support/env.ts";

export class SecuritySettings {
  page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async open(): Promise<void> {
    await this.page.goto(`${APP_URL}/settings?tab=security`);
    await this.status.waitFor();
  }

  /** "Two-factor sign-in is on" / "… is off". */
  get status(): Locator {
    return this.page.getByRole("status").filter({ hasText: "Two-factor sign-in is" });
  }

  /** Closes a dialog left open (e.g. after a refused password), then reads the status. */
  async waitForStatus(state: "on" | "off"): Promise<void> {
    if (await this.dialog.isVisible()) {
      await this.dialog.getByRole("button", { name: "Cancel" }).click();
      await this.dialog.waitFor({ state: "detached" });
    }
    await this.status.getByText(`Two-factor sign-in is ${state}`).waitFor();
  }

  get dialog(): Locator {
    return this.page.getByRole("dialog");
  }

  /** Opens the app's setup, returns its secret (what a phone reads from the QR code). */
  async startApp(): Promise<string> {
    await this.page.getByRole("button", { name: "Set up" }).click();
    const key = this.dialog.getByLabel("Setup key");
    await key.waitFor();
    return (await key.innerText()).replaceAll(" ", "");
  }

  async confirmApp(code: string, password: string): Promise<void> {
    await this.dialog.getByLabel("Code from the app").fill(code);
    await this.dialog.getByLabel("Your password").fill(password);
    await this.dialog.getByRole("button", { name: "Turn on" }).click();
  }

  /** The codes in the "Save your recovery codes" dialog; closes it. */
  async takeRecoveryCodes(): Promise<string[]> {
    const list = this.page.getByRole("list", { name: "Recovery codes" });
    await list.waitFor();
    const codes = (await list.getByRole("listitem").allInnerTexts()).map((c) => c.trim());
    await this.page.getByRole("button", { name: "I've saved them" }).click();
    await list.waitFor({ state: "detached" });
    return codes;
  }

  async addKey(name: string, password: string): Promise<void> {
    await this.page.getByRole("button", { name: "Add a key" }).click();
    await this.dialog.getByLabel("Name").fill(name);
    await this.dialog.getByLabel("Your password").fill(password);
    await this.dialog.getByRole("button", { name: "Add key" }).click();
  }

  get keys(): Locator {
    return this.page.getByRole("list", { name: "Security keys" });
  }

  async renameKey(from: string, to: string): Promise<void> {
    await this.page.getByRole("button", { name: `Rename ${from}` }).click();
    await this.dialog.getByLabel("Name").fill(to);
    await this.dialog.getByRole("button", { name: "Save" }).click();
    await this.dialog.waitFor({ state: "detached" });
  }

  /** `what`: "the authenticator app" or a key's name. Leaves the dialog open on a refusal. */
  async remove(what: string, password: string): Promise<void> {
    const name = what === "the authenticator app" ? "Remove the authenticator app" : `Remove ${what}`;
    await this.page.getByRole("button", { name, exact: true }).click();
    await this.dialog.getByLabel("Your password").fill(password);
    await this.dialog.getByRole("button", { name: "Remove", exact: true }).click();
  }

  async newRecoveryCodes(password: string): Promise<void> {
    await this.page.getByRole("button", { name: "New codes" }).click();
    await this.dialog.getByLabel("Your password").fill(password);
    await this.dialog.getByRole("button", { name: "Make new codes" }).click();
  }
}
