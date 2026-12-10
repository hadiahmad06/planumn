"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { MailIcon } from "@/components/ui/icons";
import { browserSupabase } from "./client";
import { passwordRules, validPassword } from "./validation";
const field =
  "mt-1 w-full rounded-row border border-border-strong bg-surface px-3 py-2 focus-visible:outline-2 focus-visible:outline-accent";
/** Written by Michael's Codex. Signup without a session awaits confirmation. */
export function AuthForm({ onSuccess }: { onSuccess?: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (
      mode === "register" &&
      (!validPassword(password) || password !== confirmation)
    ) {
      setError("Check the password requirements and matching confirmation.");
      return;
    }
    setPending(true);
    try {
      const client = browserSupabase();
      const result =
        mode === "login"
          ? await client.auth.signInWithPassword({
              email: email.trim(),
              password,
            })
          : await client.auth.signUp({
              email: email.trim(),
              password,
              options: {
                emailRedirectTo: `${window.location.origin}/auth/callback`,
              },
            });
      if (result.error) throw result.error;
      if (result.data.session) onSuccess?.();
      else {
        setMessage("Check your email for a confirmation link, then sign in.");
        setCooldown(60);
      }
      setPassword("");
      setConfirmation("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed. Try again.");
    } finally {
      setPending(false);
    }
  }
  async function resend() {
    setPending(true);
    setError("");
    try {
      const { error } = await browserSupabase().auth.resend({
        type: "signup",
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      setCooldown(60);
      setMessage("Confirmation email sent. Check your inbox.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Email could not be sent.");
    } finally {
      setPending(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <SegmentedControl
        label="Sign in or create an account"
        className="flex w-full"
        value={mode}
        onChange={(value) => {
          setMode(value);
          setError("");
          setMessage("");
        }}
        options={[
          { value: "login", label: "Sign in" },
          { value: "register", label: "Create account" },
        ]}
      />
      <label className="block">
        Email
        <input
          className={field}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label className="block">
        Password
        <input
          className={field}
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {mode === "register" && (
        <>
          <label className="block">
            Confirm password
            <input
              className={field}
              type="password"
              autoComplete="new-password"
              required
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </label>
          <ul className="space-y-1 text-xs text-text-secondary">
            {passwordRules.map((rule) => (
              <li key={rule.label}>
                {rule.test(password) ? "✓ " : "○ "}
                {rule.label}
              </li>
            ))}
          </ul>
        </>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {message && (
        <div role="status">
          <p>{message}</p>
          <Button
            variant="secondary"
            size="sm"
            icon={<MailIcon />}
            className="mt-2"
            disabled={cooldown > 0 || pending}
            onClick={() => void resend()}
          >
            {cooldown ? `Resend in ${cooldown}s` : "Resend confirmation"}
          </Button>
        </div>
      )}
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending
          ? "Please wait…"
          : mode === "login"
            ? "Sign in"
            : "Create account"}
      </Button>
    </form>
  );
}
