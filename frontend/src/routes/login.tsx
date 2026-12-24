import { useMutation } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowDown, BookOpenText, KeyRound } from "lucide-react";
import { useRef, useState } from "react";

import { Altcha, type AltchaHandle } from "@/components/altcha";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Walkthrough } from "@/features/showcase/walkthrough";
import {
  ensureSession,
  finishLogin,
  login,
  loginKeyOptions,
  type SecondStep,
  SecondStepError,
} from "@/lib/auth";
import { getCredential, keyError, webauthnAvailable } from "@/lib/webauthn";

export const Route = createFileRoute("/login")({
  beforeLoad: async () => {
    // If the session can't be checked, show the form: signing in will say what's wrong.
    if (await ensureSession().catch(() => false)) throw redirect({ to: "/chat" });
  },
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  // The solved captcha (spec 0015), or null while the widget is still working on one.
  const [captcha, setCaptcha] = useState<string | null>(null);
  const altcha = useRef<AltchaHandle>(null);
  const [step, setStep] = useState<SecondStep | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const signedIn = () => void navigate({ to: "/chat" });
  const signIn = useMutation({
    mutationFn: (payload: string) => login(username, password, payload),
    // Each captcha works once: solve a new one for the next attempt (or for starting over).
    onSettled: () => altcha.current?.renew(),
    onSuccess: (next) => {
      setNotice(null);
      if (next) setStep(next);
      else signedIn();
    },
  });

  return (
    <div className="relative grid min-h-svh bg-muted/40 lg:grid-cols-[minmax(0,1.5fr)_minmax(24rem,1fr)]">
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>
      {/* On a phone the sign-in comes first and the walkthrough follows below it (spec 0016). */}
      <div
        id="walkthrough"
        className="order-2 flex min-w-0 items-center justify-center border-t bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--color-primary)_10%,transparent),transparent_60%)] px-4 py-10 sm:px-8 lg:order-1 lg:border-t-0 lg:border-r lg:px-12 xl:px-16"
      >
        <Walkthrough className="w-full max-w-4xl" />
      </div>
      <div className="order-1 flex min-h-svh flex-col items-center justify-center gap-6 p-4 lg:order-2">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <div className="mb-2 flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <BookOpenText className="size-5" />
            </div>
            <CardTitle className="text-xl">Sign in to RAG Lab</CardTitle>
            <CardDescription>
              {step
                ? "Two-factor sign-in is on for this account. Confirm it's you."
                : "Use the account you created with createsuperuser."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {step && (
              <SecondStepForm
                step={step}
                onDone={signedIn}
                onStartOver={(message) => {
                  setStep(null);
                  setPassword("");
                  setNotice(message);
                }}
              />
            )}
            <form
              hidden={!!step}
              aria-label="Sign in"
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (captcha) signIn.mutate(captcha);
              }}
            >
              <div className="grid gap-2">
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <Altcha ref={altcha} onChange={setCaptcha} />
              {notice && !signIn.error && <p className="text-sm text-destructive">{notice}</p>}
              {signIn.error && <p className="text-sm text-destructive">{signIn.error.message}</p>}
              <Button type="submit" disabled={signIn.isPending || !captcha}>
                {signIn.isPending ? "Signing in…" : captcha ? "Sign in" : "Checking you're human…"}
              </Button>
            </form>
          </CardContent>
        </Card>
        <a
          href="#walkthrough"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline lg:hidden"
        >
          No account? Take a look inside <ArrowDown className="size-4" />
        </a>
      </div>
    </div>
  );
}

/** The code from an authenticator app, a recovery code, or a security key. */
function SecondStepForm({
  step,
  onDone,
  onStartOver,
}: {
  step: SecondStep;
  onDone: () => void;
  onStartOver: (message: string | null) => void;
}) {
  const [code, setCode] = useState("");
  const hasApp = step.methods.includes("totp");
  const canUseKey = step.methods.includes("webauthn") && webauthnAvailable();
  const finish = useMutation({
    mutationFn: async (proof: "code" | "key") => {
      if (proof === "code") return finishLogin(step.mfaToken, { code: code.trim() });
      let credential: object;
      try {
        credential = await getCredential(await loginKeyOptions(step.mfaToken));
      } catch (error) {
        if (error instanceof SecondStepError) throw error;
        throw new Error(keyError(error));
      }
      return finishLogin(step.mfaToken, { credential });
    },
    onSuccess: onDone,
    onError: (error) => {
      // The 5-minute token ran out or was used: the password step has to be done again.
      if (error instanceof SecondStepError && error.code === "expired") onStartOver(error.message);
    },
  });

  return (
    <form
      aria-label="Second step"
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.trim()) finish.mutate("code");
      }}
    >
      {canUseKey && (
        <>
          <Button type="button" disabled={finish.isPending} onClick={() => finish.mutate("key")}>
            <KeyRound /> Use a security key or passkey
          </Button>
          <p className="text-center text-xs text-muted-foreground">or enter a code</p>
        </>
      )}
      <div className="grid gap-2">
        <Label htmlFor="code">{hasApp ? "Authentication code" : "Recovery code"}</Label>
        <Input
          id="code"
          autoComplete="one-time-code"
          inputMode={hasApp ? "numeric" : "text"}
          autoFocus={!canUseKey}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-describedby="code-hint"
        />
        <p id="code-hint" className="text-xs text-muted-foreground">
          {hasApp
            ? "The 6-digit code from your authenticator app, or one of your recovery codes."
            : step.methods.includes("webauthn") && !canUseKey
              ? "Security keys only work on https or localhost. Use a recovery code here."
              : "One of the recovery codes you saved."}
        </p>
      </div>
      {finish.error && (
        <p role="alert" className="text-sm text-destructive">
          {finish.error.message}
        </p>
      )}
      <Button
        type="submit"
        variant={canUseKey ? "outline" : "default"}
        disabled={finish.isPending || !code.trim()}
      >
        {finish.isPending ? "Checking…" : "Verify"}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => onStartOver(null)}>
        Back to sign in
      </Button>
    </form>
  );
}
