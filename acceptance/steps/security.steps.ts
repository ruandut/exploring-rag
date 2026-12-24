// Steps for docs/specs/0015-foundation-captcha-and-2fa.feature.md: the captcha, rate limits and
// two-factor sign-in.
import assert from "node:assert/strict";

import { Given, Then, When } from "@cucumber/cucumber";

import { AdminLogin } from "../pages/admin-login.ts";
import { AppShell } from "../pages/app-shell.ts";
import { LoginPage } from "../pages/login-page.ts";
import { SecuritySettings } from "../pages/security-settings.ts";
import { solveCaptcha } from "../support/altcha.ts";
import { ApiClient, createTestUser, runDjango } from "../support/app.ts";
import { APP_URL } from "../support/env.ts";
import { totp } from "../support/totp.ts";
import type { AppWorld } from "../support/world.ts";

const MFA = "/api/auth/mfa/";

/**
 * A code from the app nobody has used yet. allauth refuses a code twice while it's valid, and
 * accepts the step either side of now, so a scenario can sign in more than once a minute.
 */
function freshCode(world: AppWorld): string {
  for (const step of [0, 1, -1]) {
    const code = totp(world.totpSecret!, step);
    if (!world.usedCodes.has(code)) {
      world.usedCodes.add(code);
      return code;
    }
  }
  throw new Error("Every code valid right now has been used");
}

/** Password + captcha, and the second step's token. */
async function startSecondStep(world: AppWorld): Promise<string> {
  const res = await new ApiClient().askForTokens(world.user);
  assert.equal(res.body?.mfa_required, true, res.text);
  return res.body.mfa_token;
}

async function finishWithCode(world: AppWorld, code: string) {
  const token = await startSecondStep(world);
  world.lastApiResponse = await new ApiClient().post(`${MFA}login/`, { mfa_token: token, code });
}

async function setUpAppThroughApi(world: AppWorld, api: ApiClient, password: string) {
  const setup = await api.post(`${MFA}totp/setup/`, {});
  assert.equal(setup.status, 200, setup.text);
  world.totpSecret = setup.body.secret;
  const res = await api.post(`${MFA}totp/`, { code: freshCode(world), password });
  assert.equal(res.status, 201, res.text);
  world.recoveryCodes = res.body.recovery_codes;
}

// --- the captcha ---------------------------------------------------------------------------

When(
  "I ask for tokens with my username and password but no captcha",
  async function (this: AppWorld) {
    this.lastApiResponse = await new ApiClient().post("/api/auth/token/", {
      username: this.user.username,
      password: this.user.password,
    });
  },
);

Then("I'm refused with {string}", async function (this: AppWorld, message: string) {
  assert.equal(this.lastApiResponse?.status, 400);
  assert.deepEqual(this.lastApiResponse?.body, { altcha: [message] });
});

Then("the refusal doesn't say whether my password was right", async function (this: AppWorld) {
  const wrong = await new ApiClient().post("/api/auth/token/", {
    username: this.user.username,
    password: "not-my-password",
  });
  assert.equal(wrong.status, this.lastApiResponse?.status);
  assert.deepEqual(wrong.body, this.lastApiResponse?.body);
});

Given("I asked for tokens with a solved captcha", async function (this: AppWorld) {
  this.captchaPayload = await solveCaptcha();
  const res = await new ApiClient().post("/api/auth/token/", {
    username: this.user.username,
    password: this.user.password,
    altcha: this.captchaPayload,
  });
  assert.equal(res.status, 200, res.text);
});

When("I ask for tokens again with the same solution", async function (this: AppWorld) {
  this.lastApiResponse = await new ApiClient().post("/api/auth/token/", {
    username: this.user.username,
    password: this.user.password,
    altcha: this.captchaPayload,
  });
});

Then("I'm refused", async function (this: AppWorld) {
  const res = this.lastApiResponse!;
  assert.ok(res.status >= 400 && res.status < 500, `Expected a refusal, got ${res.status}`);
  assert.equal(res.body?.access, undefined);
});

Then("the {string} button waits for the captcha", async function (this: AppWorld, name: string) {
  const login = new LoginPage(this.page);
  const waiting = login.form.getByRole("button", { name: "Checking you're human…" });
  await waiting.waitFor();
  assert.equal(await waiting.isDisabled(), true);
  await login.form.getByRole("button", { name, exact: true }).waitFor({ timeout: 15_000 });
});

// --- setting up 2FA ------------------------------------------------------------------------

When("I open the security settings", async function (this: AppWorld) {
  await new SecuritySettings(this.page).open();
});

When(
  "I add an authenticator app with a code from it and my password",
  async function (this: AppWorld) {
    const settings = new SecuritySettings(this.page);
    this.totpSecret = await settings.startApp();
    await settings.confirmApp(freshCode(this), this.user.password);
  },
);

Then("I'm shown {int} recovery codes once", async function (this: AppWorld, count: number) {
  const codes = await new SecuritySettings(this.page).takeRecoveryCodes();
  assert.equal(codes.length, count);
  this.oldRecoveryCodes = this.recoveryCodes;
  this.recoveryCodes = codes;
  // Once: the page shows how many are left, never the codes themselves.
  for (const code of codes) assert.equal(await this.page.getByText(code).count(), 0);
});

Then("two-factor sign-in is on", async function (this: AppWorld) {
  await new SecuritySettings(this.page).waitForStatus("on");
});

Then("two-factor sign-in is off", async function (this: AppWorld) {
  await new SecuritySettings(this.page).waitForStatus("off");
});

Given("I have an authenticator app", async function (this: AppWorld) {
  await setUpAppThroughApi(this, this.api, this.user.password);
});

// --- signing in with 2FA -------------------------------------------------------------------

When(
  "I ask for tokens with my username, password and a solved captcha",
  async function (this: AppWorld) {
    this.lastApiResponse = await new ApiClient().askForTokens(this.user);
  },
);

Then("I get no tokens, only a second step", async function (this: AppWorld) {
  const body = this.lastApiResponse?.body;
  assert.equal(this.lastApiResponse?.status, 200);
  assert.equal(body.mfa_required, true);
  assert.ok(body.mfa_token);
  assert.equal(body.access, undefined);
  assert.equal(body.refresh, undefined);
});

Then("I'm asked for an authentication code", async function (this: AppWorld) {
  await new LoginPage(this.page).codeInput.waitFor();
  assert.ok(this.page.url().endsWith("/login"), "No tokens yet, so still on the sign-in page");
});

When("I enter a code from my authenticator app", async function (this: AppWorld) {
  await new LoginPage(this.page).enterCode(freshCode(this));
});

When("I finish signing in with one of my recovery codes", async function (this: AppWorld) {
  await finishWithCode(this, this.recoveryCodes[0]);
});

When(
  "I finish signing in with the same recovery code again",
  async function (this: AppWorld) {
    await finishWithCode(this, this.recoveryCodes[0]);
  },
);

Then("I'm signed in", async function (this: AppWorld) {
  assert.equal(this.lastApiResponse?.status, 200, JSON.stringify(this.lastApiResponse?.body));
  const me = new ApiClient();
  me.accessToken = this.lastApiResponse!.body.access;
  assert.equal((await me.get("/api/auth/me/")).body.username, this.user.username);
});

When("I give {int} wrong codes at the second step", async function (this: AppWorld, n: number) {
  this.mfaToken = await startSecondStep(this);
  const wrong = String((Number(totp(this.totpSecret!)) + 500_000) % 1_000_000).padStart(6, "0");
  for (let i = 0; i < n; i++) {
    const res = await new ApiClient().post(`${MFA}login/`, { mfa_token: this.mfaToken, code: wrong });
    assert.equal(res.status, 400, res.text);
  }
});

Then("my second step is locked", async function (this: AppWorld) {
  const res = await new ApiClient().post(`${MFA}login/`, { mfa_token: this.mfaToken, code: "000000" });
  assert.equal(res.status, 403, res.text);
  assert.equal(res.body.code, "locked");
});

Then("even a right code is refused while it's locked", async function (this: AppWorld) {
  const res = await new ApiClient().post(`${MFA}login/`, {
    mfa_token: this.mfaToken,
    code: freshCode(this),
  });
  assert.equal(res.status, 403, res.text);
});

// --- security keys -------------------------------------------------------------------------

Given("my browser has a security key", async function (this: AppWorld) {
  // Chromium's virtual authenticator: a platform-independent stand-in for a USB key that
  // always answers (WebAuthn works on localhost, which counts as a secure context).
  const cdp = await this.context.newCDPSession(this.page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "usb",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
});

When(
  "I add a security key named {string} with my password",
  async function (this: AppWorld, name: string) {
    await new SecuritySettings(this.page).addKey(name, this.user.password);
  },
);

Then("my security keys are {string}", async function (this: AppWorld, names: string) {
  const list = new SecuritySettings(this.page).keys;
  const expected = names.split(", ");
  await list.getByText(expected.at(-1)!, { exact: true }).waitFor();
  // Each item reads "<name>\nAdded …, never used".
  const items = await list.getByRole("listitem").allInnerTexts();
  assert.deepEqual(
    items.map((text) => text.split("\n")[0].trim()),
    expected,
  );
});

When(
  "I rename the security key {string} to {string}",
  async function (this: AppWorld, from: string, to: string) {
    await new SecuritySettings(this.page).renameKey(from, to);
  },
);

When(
  "I sign out and sign in again with my username and password",
  async function (this: AppWorld) {
    await new AppShell(this.page).signOut();
    await new LoginPage(this.page).signIn(this.user);
  },
);

When("I use my security key", async function (this: AppWorld) {
  await this.page.getByRole("button", { name: "Use a security key or passkey" }).click();
});

When(
  "I remove the security key {string} with my password",
  async function (this: AppWorld, name: string) {
    await new SecuritySettings(this.page).remove(name, this.user.password);
  },
);

When("I remove the authenticator app with my password", async function (this: AppWorld) {
  await new SecuritySettings(this.page).remove("the authenticator app", this.user.password);
});

When(
  "I try to remove the authenticator app with the password {string}",
  async function (this: AppWorld, password: string) {
    await new SecuritySettings(this.page).remove("the authenticator app", password);
  },
);

Then("signing in asks for no code", async function (this: AppWorld) {
  const res = await new ApiClient().askForTokens(this.user);
  assert.equal(res.status, 200, res.text);
  assert.ok(res.body.access, "Expected tokens straight away");
});

Given("another user has a security key", async function (this: AppWorld) {
  this.otherUser = createTestUser("other");
  // Stored as foundation.mfa stores one (allauth's Authenticator row). Nothing here reads the
  // credential: refusing someone else's key must happen before it's ever looked at.
  this.theirKeyId = Number(
    runDjango(
      "from allauth.mfa.models import Authenticator\n" +
        "from django.contrib.auth import get_user_model\n" +
        `u = get_user_model().objects.get(username=${JSON.stringify(this.otherUser.username)})\n` +
        "k = Authenticator.objects.create(user=u, type=Authenticator.Type.WEBAUTHN," +
        " data={'name': 'Their key', 'credential': {}})\n" +
        "print(k.pk)",
    ),
  );
});

When("I try to rename and remove their key by its id", async function (this: AppWorld) {
  const url = `${MFA}keys/${this.theirKeyId}/`;
  this.statuses = [
    (await this.api.request("PATCH", url, { name: "Mine now" })).status,
    (await this.api.request("DELETE", url, { password: this.user.password })).status,
  ];
});

Then("both answer {int}", async function (this: AppWorld, status: number) {
  assert.deepEqual(this.statuses, [status, status]);
});

Then("their key is unchanged", async function (this: AppWorld) {
  const name = runDjango(
    "from allauth.mfa.models import Authenticator\n" +
      `print(Authenticator.objects.get(pk=${this.theirKeyId}).data['name'])`,
  );
  assert.equal(name, "Their key");
});

// --- recovery codes ------------------------------------------------------------------------

When("I make new recovery codes with my password", async function (this: AppWorld) {
  await new SecuritySettings(this.page).newRecoveryCodes(this.user.password);
});

Then("my old recovery codes no longer work", async function (this: AppWorld) {
  assert.ok(this.oldRecoveryCodes.length, "There were no old codes to try");
  await finishWithCode(this, this.oldRecoveryCodes[0]);
  assert.equal(this.lastApiResponse?.status, 400, JSON.stringify(this.lastApiResponse?.body));
});

// --- rate limits and headers ---------------------------------------------------------------

When(
  "I ask for tokens {int} times in a minute without a captcha",
  async function (this: AppWorld, times: number) {
    const client = new ApiClient();
    this.statuses = [];
    for (let i = 0; i < times; i++) {
      const res = await client.post("/api/auth/token/", {
        username: this.user.username,
        password: "guess",
      });
      this.statuses.push(res.status);
    }
  },
);

Then("the last answer is {int}", async function (this: AppWorld, status: number) {
  assert.equal(this.statuses.at(-1), status, `Answers: ${this.statuses.join(", ")}`);
});

When("I call {string}", async function (this: AppWorld, path: string) {
  const res = await fetch(new URL(path, APP_URL));
  this.lastHeaders = res.headers;
});

Then(
  "the response has a Content Security Policy, a Permissions-Policy and {string}",
  async function (this: AppWorld, header: string) {
    const headers = this.lastHeaders!;
    assert.match(headers.get("content-security-policy") ?? "", /default-src 'self'/);
    assert.ok(headers.get("permissions-policy"), "No Permissions-Policy");
    const [name, value] = header.split(": ");
    assert.equal(headers.get(name), value);
  },
);

// --- the Django admin ----------------------------------------------------------------------

Given("I am a superuser with an authenticator app", async function (this: AppWorld) {
  this.user = createTestUser("boss", { superuser: true });
  this.api = new ApiClient();
  await this.api.login(this.user);
  await setUpAppThroughApi(this, this.api, this.user.password);
});

When(
  "I sign in to the Django admin with my password and no code",
  async function (this: AppWorld) {
    await new AdminLogin(this.page).signIn(this.user.username, this.user.password);
  },
);

When(
  "I sign in to the Django admin with my password and a code from my authenticator app",
  async function (this: AppWorld) {
    await new AdminLogin(this.page).signIn(this.user.username, this.user.password, freshCode(this));
  },
);

Then("the admin refuses me", async function (this: AppWorld) {
  assert.ok(this.page.url().includes("/admin/login/"), this.page.url());
  assert.equal(await new AdminLogin(this.page).isInAdmin(), false);
});

Then("I'm in the Django admin", async function (this: AppWorld) {
  await this.page.getByRole("heading", { name: "Site administration" }).waitFor();
});
