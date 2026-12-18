"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, KeyRound, Loader2, Lock, Mail, Moon, ShieldCheck, Sun } from "lucide-react";
import { SitcodeMailLogo } from "@/components/Logo";
import { useTheme } from "@/components/ThemeProvider";

export default function LoginPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [needsTwoFactor, setNeedsTwoFactor] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          totpCode: needsTwoFactor ? totpCode.trim() : undefined,
        }),
      });
      const data = await res.json();

      if (data.requiresTwoFactor && !data.authenticated) {
        setNeedsTwoFactor(true);
        if (data.error) setError(data.error);
        setLoading(false);
        return;
      }

      if (!res.ok) {
        setError(data.error || "Anmeldung fehlgeschlagen.");
        setLoading(false);
        return;
      }

      router.push("/mail");
      router.refresh();
    } catch {
      setError("Verbindung zum Server fehlgeschlagen.");
      setLoading(false);
    }
  }

  return (
    <div className="bg-grid relative flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label="Farbschema wechseln"
        className="btn-secondary fixed top-4 right-4 size-10 p-0"
      >
        {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </button>

      <div className="panel w-full max-w-md p-7 shadow-2xl sm:p-9">
        <div className="mb-7 flex flex-col items-center text-center">
          <SitcodeMailLogo className="mb-3 scale-110" />
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted">
            Self-Hosted Mailserver · sitcode.de
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-muted">
              E-Mail-Adresse
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-dim" />
              <input
                id="email"
                type="email"
                required
                autoComplete="username"
                placeholder="simonschanz@sitcode.de"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading || needsTwoFactor}
                className="input-field pl-10"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-xs font-medium text-muted">
              Passwort
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-dim" />
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading || needsTwoFactor}
                className="input-field pl-10"
              />
            </div>
          </div>

          {needsTwoFactor && (
            <div className="rounded-lg border border-neon/40 bg-neon/5 p-3.5">
              <label
                htmlFor="totp"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-neon"
              >
                <KeyRound className="size-3.5" />
                Zwei-Faktor-Code (Authenticator-App)
              </label>
              <input
                id="totp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                autoFocus
                placeholder="123456"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                className="input-field font-mono text-center text-lg tracking-[0.35em]"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-xs text-danger"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" disabled={loading} className="btn-primary mt-2 w-full py-2.5">
            {loading ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Anmelden…
              </>
            ) : needsTwoFactor ? (
              "Code bestätigen"
            ) : (
              "Anmelden"
            )}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-center gap-2 border-t border-line-soft pt-4 text-[11px] text-dim">
          <ShieldCheck className="size-3.5 text-neon" />
          <span>Geschützter Zugang · Keine öffentliche Registrierung</span>
        </div>
      </div>
    </div>
  );
}
