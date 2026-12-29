// Steps for docs/specs/0017-refresh-token-cookie.feature.md: where the sign-in tokens live, and
// what ends a session.
import assert from "node:assert/strict";

import { Given, Then, When } from "@cucumber/cucumber";
import type { Page } from "playwright";

import { AppShell } from "../pages/app-shell.ts";
import { ApiClient, REFRESH_COOKIE, runDjango } from "../support/app.ts";
import { APP_URL } from "../support/env.ts";
import { SocketClient } from "../support/socket.ts";
import type { AppWorld } from "../support/world.ts";

const chatHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Chat" });
const isApiCall = (url: URL) => url.pathname.startsWith("/api/");

/** The refresh token in the browser's cookie jar, which only the test (not the page) can read. */
async function refreshCookie(world: AppWorld) {
  const cookies = await world.context.cookies();
  return cookies.find((c) => c.name === REFRESH_COOKIE.name);
}

/** Use a copied refresh token from somewhere that isn't the person's browser. */
async function useCopy(token: string) {
  const thief = new ApiClient();
  thief.refreshToken = token;
  return thief.refresh();
}

// --- where the tokens are --------------------------------------------------------------------

Given("my browser still holds tokens from the older version", async function (this: AppWorld) {
  // A static file gives the origin without loading the app.
  await this.page.goto(`${APP_URL}/favicon.svg`);
  await this.page.evaluate(({ access, refresh }) => {
    localStorage.setItem("rag.access", access);
    localStorage.setItem("rag.refresh", refresh);
  }, this.user.tokens);
});

Then("my browser's storage holds no token", async function (this: AppWorld) {
  // Every JWT starts with "eyJ" (base64 for `{"`), whatever key it might be stored under.
  await this.page.waitForFunction(
    () => !/eyJ|rag\.(access|refresh)/.test(JSON.stringify([localStorage, sessionStorage])),
    null,
    { timeout: 5_000 },
  );
});

Then("my refresh token is in a cookie page scripts can't read", async function (this: AppWorld) {
  const cookie = await refreshCookie(this);
  assert.ok(cookie, "No refresh token cookie");
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.sameSite, "Strict");
  assert.equal(cookie.path, REFRESH_COOKIE.path);
  assert.ok(!(await this.page.evaluate(() => document.cookie)).includes(cookie.name));
});

Then("the answer has an access token and no refresh token", async function (this: AppWorld) {
  assert.equal(this.lastApiResponse?.status, 200);
  assert.deepEqual(Object.keys(this.lastApiResponse!.body), ["access"]);
});

// --- reloads, tabs and outages ----------------------------------------------------------------

When("I reload the page {int} times", async function (this: AppWorld, times: number) {
  // Impatiently: each reload may cut off the refresh the one before it started.
  for (let i = 0; i < times; i++) await this.page.reload();
});

Given("I have RAG Lab open in a second tab", async function (this: AppWorld) {
  this.secondTab = await this.context.newPage();
  await this.secondTab.goto(`${APP_URL}/chat`);
  await chatHeading(this.secondTab).waitFor();
});

When("15 minutes pass in both tabs", async function (this: AppWorld) {
  // Each tab renews its token on a timer just before the 15 minutes are up: both fire here.
  const renewed = [this.page, this.secondTab!].map((tab) =>
    tab.waitForResponse((r) => r.url().endsWith("/api/auth/token/refresh/")),
  );
  await Promise.all([this.page, this.secondTab!].map((tab) => tab.clock.fastForward("15:00")));
  await Promise.all(renewed);
});

When("I reload both tabs at the same time", async function (this: AppWorld) {
  await Promise.all([this.page.reload(), this.secondTab!.reload()]);
});

Then("both tabs are on the {string} page", async function (this: AppWorld, title: string) {
  for (const tab of [this.page, this.secondTab!]) {
    await tab.getByRole("heading", { level: 1, name: title }).waitFor();
  }
});

Then("the second tab is on the sign-in page", async function (this: AppWorld) {
  await this.secondTab!.waitForURL("**/login");
  await this.secondTab!.getByRole("form", { name: "Sign in" }).waitFor();
});

When("RAG Lab can't be reached", async function (this: AppWorld) {
  await this.context.route(isApiCall, (route) => route.abort("connectionrefused"));
});

When("RAG Lab can be reached again", async function (this: AppWorld) {
  await this.context.unroute(isApiCall);
});

// --- ending a session -------------------------------------------------------------------------

When("I sign out", async function (this: AppWorld) {
  await new AppShell(this.page).signOut();
});

When("I try to sign out", async function (this: AppWorld) {
  await new AppShell(this.page).pressSignOut();
});

When("I sign out, keeping a copy of my refresh token", async function (this: AppWorld) {
  this.copiedRefreshToken = (await refreshCookie(this))?.value;
  assert.ok(this.copiedRefreshToken, "No refresh token to copy");
  await new AppShell(this.page).signOut();
});

When("the copy of my refresh token is used", async function (this: AppWorld) {
  this.lastApiResponse = await useCopy(this.copiedRefreshToken!);
});

Given("my first refresh token was replaced a minute ago", async function (this: AppWorld) {
  // Opening the app replaced it just now; move that back past the 10-second grace for races.
  const jti = JSON.parse(
    Buffer.from(this.user.tokens.refresh.split(".")[1], "base64url").toString(),
  ).jti as string;
  const moved = runDjango(
    "from datetime import timedelta\n" +
      "from django.utils import timezone\n" +
      "from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken\n" +
      `rows = BlacklistedToken.objects.filter(token__jti=${JSON.stringify(jti)})\n` +
      "print(rows.update(blacklisted_at=timezone.now() - timedelta(minutes=1)))",
  );
  assert.equal(moved, "1", "The first refresh token was never replaced");
});

When("a copy of my first refresh token is used", async function (this: AppWorld) {
  this.lastApiResponse = await useCopy(this.user.tokens.refresh);
});

When("an admin changes my password", async function (this: AppWorld) {
  runDjango(
    "from django.contrib.auth import get_user_model\n" +
      `u = get_user_model().objects.get(username=${JSON.stringify(this.user.username)})\n` +
      "u.set_password('a-new-password-1')\nu.save()",
  );
});

// --- other sites ------------------------------------------------------------------------------

When(
  "another site asks for a new access token with my refresh cookie",
  async function (this: AppWorld) {
    // SameSite=Strict already keeps browsers from sending it; the server must refuse regardless.
    this.lastApiResponse = await this.api.refresh({ origin: "https://another-site.example" });
  },
);

When("I exchange my refresh token without the app's header", async function (this: AppWorld) {
  this.lastApiResponse = await this.api.refresh({ appHeader: false });
});

Then("I'm refused with status {int}", async function (this: AppWorld, status: number) {
  assert.equal(this.lastApiResponse?.status, status, JSON.stringify(this.lastApiResponse?.body));
  assert.equal(this.lastApiResponse?.body?.access, undefined);
});

// --- the websocket ----------------------------------------------------------------------------

Given(
  "my websocket is connected with a token that lasts {int} seconds",
  async function (this: AppWorld, seconds: number) {
    const [token, exp] = runDjango(
      "from datetime import timedelta\n" +
        "from django.contrib.auth import get_user_model\n" +
        "from rest_framework_simplejwt.tokens import AccessToken\n" +
        `u = get_user_model().objects.get(username=${JSON.stringify(this.user.username)})\n` +
        "t = AccessToken.for_user(u)\n" +
        `t.set_exp(lifetime=timedelta(seconds=${seconds}))\n` +
        "print(t, t['exp'])",
    ).split(" ");
    this.tokenExpiry = Number(exp);
    this.sockets.mine = await SocketClient.open();
    this.sockets.mine.send({ type: "auth", token });
    await this.sockets.mine.waitFor((e) => e.type === "auth.ok");
  },
);

Then(
  "my websocket is closed with code {int} when the token expires",
  async function (this: AppWorld, code: number) {
    assert.equal(await this.sockets.mine.waitForClose(), code);
    assert.ok(this.sockets.mine.closedAt! >= this.tokenExpiry! * 1000 - 50, "Closed too early");
  },
);

When("I send my websocket a fresh token", async function (this: AppWorld) {
  const { mine } = this.sockets;
  const before = mine.events.length;
  mine.send({ type: "auth", token: this.api.accessToken });
  await mine.waitFor((e) => mine.events.indexOf(e) >= before && e.type === "auth.ok");
});

Then(
  "my websocket is still open after the first token expires",
  async function (this: AppWorld) {
    const { mine } = this.sockets;
    await new Promise((r) => setTimeout(r, this.tokenExpiry! * 1000 + 1_000 - Date.now()));
    assert.equal(mine.closeCode, null);
    mine.send({ type: "ping" });
    await mine.waitFor((e) => e.type === "pong");
  },
);
