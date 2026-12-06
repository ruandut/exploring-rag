// Solves the sign-in captcha (spec 0015) the way the browser's altcha widget does, for
// scenarios that talk to the API directly. The server (django-foundation) signs a challenge
// sha256(salt + n) for a secret n; we try n = 0, 1, 2… until the hash matches. That costs the
// client CPU, and the server also refuses anything redeemed under 3 s after it was issued, so
// guessing passwords stays slow however fast the solver is.
import { createHash } from "node:crypto";

import { APP_URL } from "./env.ts";

type Challenge = {
  algorithm: string;
  challenge: string;
  max_number: number;
  salt: string;
  signature: string;
};

/** The server's minimum time between issuing a challenge and accepting it, plus a margin. */
const MIN_WAIT_MS = 3_200;

export async function solveCaptcha(): Promise<string> {
  const res = await fetch(new URL("/api/auth/captcha/", APP_URL));
  if (!res.ok) throw new Error(`Captcha challenge failed: ${res.status}`);
  const data = (await res.json()) as Challenge;
  const issued = Date.now();
  let number = 0;
  for (; number <= data.max_number; number++) {
    const hash = createHash("sha256").update(data.salt + number).digest("hex");
    if (hash === data.challenge) break;
  }
  const wait = MIN_WAIT_MS - (Date.now() - issued);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const { algorithm, challenge, salt, signature } = data;
  return Buffer.from(JSON.stringify({ algorithm, challenge, number, salt, signature })).toString(
    "base64",
  );
}
