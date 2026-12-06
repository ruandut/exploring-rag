// Steps for acceptance/screenshots/walkthrough.feature.md: capturing the sign-in page's
// walkthrough screens (spec 0016). Not part of any spec's scenarios.
import { mkdirSync } from "node:fs";

import { Given, Then, When } from "@cucumber/cucumber";

import { ChatPage } from "../pages/chat-page.ts";
import { APP_URL } from "../support/env.ts";
import type { AppWorld } from "../support/world.ts";

const OUT = new URL("../reports/screens/", import.meta.url).pathname;

Given("the window is {int} by {int}", async function (this: AppWorld, width: number, height: number) {
  await this.page.setViewportSize({ width, height });
});

When("I open a new chat", async function (this: AppWorld) {
  await new ChatPage(this.page).openNew();
});

When("the answer has finished", async function (this: AppWorld) {
  const answer = new ChatPage(this.page).latestAnswer;
  await answer.and(this.page.locator('[aria-busy="false"]')).waitFor({ timeout: 20_000 });
});

/** The current page, light then dark, without the dev-only React Query button. */
async function capture(world: AppWorld, name: string) {
  mkdirSync(OUT, { recursive: true });
  await world.page.addStyleTag({ content: ".tsqd-parent-container{display:none!important}" });
  for (const colorScheme of ["light", "dark"] as const) {
    await world.page.emulateMedia({ colorScheme });
    await world.page.waitForTimeout(400); // theme transition, fonts
    await world.page.screenshot({ path: `${OUT}${name}-${colorScheme}.png` });
  }
}

Then("I capture the walkthrough screen {string}", async function (this: AppWorld, name: string) {
  await capture(this, name);
});

Then(
  "I capture the walkthrough screen {string} at {string}",
  async function (this: AppWorld, name: string, path: string) {
    await this.page.goto(`${APP_URL}${path}`);
    await this.page.waitForLoadState("networkidle");
    await capture(this, name);
  },
);

Then(
  "I capture the walkthrough screen {string} at the suite {string}",
  async function (this: AppWorld, name: string, suite: string) {
    await this.page.goto(`${APP_URL}/benchmarks/${this.suites[suite]}`);
    await this.page.waitForLoadState("networkidle");
    await capture(this, name);
  },
);

Then(
  "I capture the walkthrough screen {string} at the run",
  async function (this: AppWorld, name: string) {
    await this.page.goto(`${APP_URL}/benchmarks/runs/${this.runId}`);
    await this.page.waitForLoadState("networkidle");
    await capture(this, name);
  },
);
