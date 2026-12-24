// Steps for docs/specs/0016-login-walkthrough.feature.md.
import assert from "node:assert/strict";

import { Given, Then, When } from "@cucumber/cucumber";

import { LoginPage } from "../pages/login-page.ts";
import { Walkthrough } from "../pages/walkthrough.ts";
import type { AppWorld } from "../support/world.ts";

async function waitForScreen(world: AppWorld, name: string, timeout = 5_000) {
  await new Walkthrough(world.page).tab(name).and(world.page.locator('[aria-selected="true"]')).waitFor({ timeout });
}

Then("I see the walkthrough {string}", async function (this: AppWorld, name: string) {
  await this.page.getByRole("region", { name }).waitFor();
});

Then(
  "it shows the screen {string} with its caption",
  async function (this: AppWorld, name: string) {
    const walkthrough = new Walkthrough(this.page);
    await waitForScreen(this, name);
    await walkthrough.shownImage.and(this.page.getByAltText(`${name} screen`)).waitFor();
    await walkthrough.region.getByText(`RAG Lab · ${name}`).waitFor();
    assert.ok((await walkthrough.caption.innerText()).trim(), "No caption title");
  },
);

Then("the walkthrough has {int} screens", async function (this: AppWorld, count: number) {
  assert.equal(await new Walkthrough(this.page).tabs.count(), count);
});

When("I pick the screen {string}", async function (this: AppWorld, name: string) {
  await new Walkthrough(this.page).tab(name).click();
});

When("I press the right arrow key in the walkthrough", async function (this: AppWorld) {
  await new Walkthrough(this.page).region.getByRole("tab", { selected: true }).focus();
  await this.page.keyboard.press("ArrowRight");
});

Then(
  "after {int} seconds it shows the screen {string}",
  async function (this: AppWorld, seconds: number, name: string) {
    await waitForScreen(this, name, seconds * 1000 + 2_000);
  },
);

When(
  "I hover over the walkthrough for {int} seconds",
  async function (this: AppWorld, seconds: number) {
    await new Walkthrough(this.page).region.hover();
    await this.page.waitForTimeout(seconds * 1000);
  },
);

Then("it still shows the screen {string}", async function (this: AppWorld, name: string) {
  assert.equal(await new Walkthrough(this.page).current(), name);
});

Then(
  "after {int} seconds it still shows the screen {string}",
  async function (this: AppWorld, seconds: number, name: string) {
    await this.page.waitForTimeout(seconds * 1000);
    assert.equal(await new Walkthrough(this.page).current(), name);
  },
);

Given("my browser asks for reduced motion", async function (this: AppWorld) {
  await this.page.emulateMedia({ reducedMotion: "reduce" });
});

Given("my browser prefers a dark theme", async function (this: AppWorld) {
  await this.page.emulateMedia({ colorScheme: "dark" });
});

Then("the screenshot shown is the dark one", async function (this: AppWorld) {
  const image = new Walkthrough(this.page).shownImage;
  await image.waitFor();
  assert.match((await image.getAttribute("src")) ?? "", /-dark[-.]/);
});

Then(
  "only {int} screenshots have been loaded",
  async function (this: AppWorld, count: number) {
    await this.page.waitForLoadState("networkidle");
    // Images the page fetched as images; the dev server also serves each import as a tiny JS
    // module (initiator "script"), which isn't the picture.
    const loaded = await this.page.evaluate(
      () =>
        (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter(
          (entry) => entry.initiatorType === "img" && entry.name.includes(".webp"),
        ).length,
    );
    assert.equal(loaded, count);
  },
);

Given("a phone-width screen", async function (this: AppWorld) {
  await this.page.setViewportSize({ width: 375, height: 812 });
});

Then("the sign-in form comes before the walkthrough", async function (this: AppWorld) {
  const form = await new LoginPage(this.page).form.boundingBox();
  const walkthrough = await new Walkthrough(this.page).region.boundingBox();
  assert.ok(form && walkthrough && form.y < walkthrough.y, "The form should be above");
});

Then("there's a link down to the walkthrough", async function (this: AppWorld) {
  const link = this.page.getByRole("link", { name: "No account? Take a look inside" });
  await link.waitFor();
  assert.equal(await link.getAttribute("href"), "#walkthrough");
});

Then("the page doesn't scroll sideways", async function (this: AppWorld) {
  const overflow = await this.page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(overflow <= 0, `The page is ${overflow}px wider than the screen`);
});
