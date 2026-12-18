"use client";

import { useState } from "react";
import { CheckCircle2, KeyRound, Loader2, Lock, PenLine, Shield, X } from "lucide-react";
import { apiFetch } from "@/lib/client-api";

type SettingsModalProps = {
  open: boolean;
  email: string;
  initialSignature: string;
  initialTotpEnabled: boolean;
  onClose: () => void;
  onSignatureUpdated: (sig: string) => void;
  onTotpChanged: (enabled: boolean) => void;
};

export function SettingsModal({
  open,
  email,
  initialSignature,
  initialTotpEnabled,
  onClose,
  onSignatureUpdated,
  onTotpChanged,
}: SettingsModalProps) {
  const [tab, setTab] = useState<"signature" | "password" | "2fa">("signature");
  const [signature, setSignature] = useState(initialSignature);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [totpEnabled, setTotpEnabled] = useState(initialTotpEnabled);
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  async function saveSignature(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    const res = await apiFetch<{ signatureHtml: string }>("/api/settings/signature", {
      method: "PUT",
      body: JSON.stringify({ signatureHtml: signature }),
    });
    setBusy(false);
    if (res.ok) {
      onSignatureUpdated(res.data.signatureHtml);
      setStatusMsg({ type: "ok", text: "Signatur gespeichert." });
    } else {
      setStatusMsg({ type: "err", text: res.data.error || "Speichern fehlgeschlagen." });
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    const res = await apiFetch("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    setBusy(false);
    if (res.ok) {
      setCurrentPassword("");
      setNewPassword("");
      setStatusMsg({ type: "ok", text: "Passwort erfolgreich geändert." });
    } else {
      setStatusMsg({ type: "err", text: res.data.error || "Passwortänderung fehlgeschlagen." });
    }
  }

  async function start2fa() {
    setBusy(true);
    setStatusMsg(null);
    const res = await apiFetch<{ secret: string; otpauthUri: string }>("/api/auth/2fa", {
      method: "POST",
    });
    setBusy(false);
    if (res.ok) {
      setTotpSetup(res.data);
    } else {
      setStatusMsg({ type: "err", text: res.data.error || "Fehler beim Starten von 2FA." });
    }
  }

  async function confirm2fa(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    const res = await apiFetch("/api/auth/2fa", {
      method: "PUT",
      body: JSON.stringify({ code: totpCode }),
    });
    setBusy(false);
    if (res.ok) {
      setTotpEnabled(true);
      setTotpSetup(null);
      setTotpCode("");
      onTotpChanged(true);
      setStatusMsg({ type: "ok", text: "Zwei-Faktor-Authentifizierung aktiviert." });
    } else {
      setStatusMsg({ type: "err", text: res.data.error || "Code ungültig." });
    }
  }

  async function disable2fa(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    const res = await apiFetch("/api/auth/2fa", {
      method: "DELETE",
      body: JSON.stringify({ password: disablePassword }),
    });
    setBusy(false);
    if (res.ok) {
      setTotpEnabled(false);
      setDisablePassword("");
      onTotpChanged(false);
      setStatusMsg({ type: "ok", text: "2FA wurde deaktiviert." });
    } else {
      setStatusMsg({ type: "err", text: res.data.error || "Deaktivierung fehlgeschlagen." });
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Postfach-Einstellungen"
    >
      <div className="panel w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div>
            <h2 className="font-mono text-sm font-semibold text-fg">Einstellungen</h2>
            <p className="text-xs text-muted">{email}</p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost size-8 p-0">
            <X className="size-4" />
          </button>
        </div>

        <div className="flex border-b border-line-soft bg-bg-2/60 px-4 pt-2">
          {[
            { id: "signature" as const, label: "Signatur", icon: PenLine },
            { id: "password" as const, label: "Passwort", icon: Lock },
            { id: "2fa" as const, label: "2FA", icon: Shield },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setStatusMsg(null);
                }}
                className={`flex items-center gap-1.5 border-b-2 px-3.5 py-2 text-xs font-medium transition ${
                  active
                    ? "border-neon text-neon"
                    : "border-transparent text-muted hover:text-fg"
                }`}
              >
                <Icon className="size-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="p-5">
          {statusMsg && (
            <div
              className={`mb-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                statusMsg.type === "ok"
                  ? "border-neon/40 bg-neon/10 text-neon"
                  : "border-danger/40 bg-danger/10 text-danger"
              }`}
            >
              <CheckCircle2 className="size-4 shrink-0" />
              <span>{statusMsg.text}</span>
            </div>
          )}

          {tab === "signature" && (
            <form onSubmit={saveSignature} className="space-y-3">
              <label className="block text-xs font-medium text-muted">
                E-Mail-Signatur (HTML oder Text)
              </label>
              <textarea
                rows={5}
                value={signature}
                onChange={(e) => setSignature(e.target.value)}
                placeholder="Viele Grüße,<br/>Simon Schanz<br/>sitcode.de"
                className="input-field font-mono text-xs"
              />
              <button type="submit" disabled={busy} className="btn-primary">
                {busy && <Loader2 className="size-4 animate-spin" />}
                Signatur speichern
              </button>
            </form>
          )}

          {tab === "password" && (
            <form onSubmit={changePassword} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Aktuelles Passwort
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="input-field"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Neues Passwort (mind. 10 Zeichen)
                </label>
                <input
                  type="password"
                  required
                  minLength={10}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="input-field"
                />
              </div>
              <button type="submit" disabled={busy} className="btn-primary">
                {busy && <Loader2 className="size-4 animate-spin" />}
                Passwort ändern
              </button>
            </form>
          )}

          {tab === "2fa" && (
            <div className="space-y-4 text-sm">
              {totpEnabled ? (
                <form onSubmit={disable2fa} className="space-y-3">
                  <div className="rounded-lg border border-neon/40 bg-neon/10 p-3 text-xs text-neon">
                    Zwei-Faktor-Authentifizierung (TOTP) ist aktiv.
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted">
                      Passwort zum Deaktivieren bestätigen
                    </label>
                    <input
                      type="password"
                      required
                      value={disablePassword}
                      onChange={(e) => setDisablePassword(e.target.value)}
                      className="input-field"
                    />
                  </div>
                  <button type="submit" disabled={busy} className="btn-danger">
                    2FA deaktivieren
                  </button>
                </form>
              ) : totpSetup ? (
                <form onSubmit={confirm2fa} className="space-y-3">
                  <p className="text-xs text-muted">
                    Hinterlege diesen Schlüssel in deiner Authenticator-App (z. B. Bitwarden,
                    Aegis, 1Password, Google Authenticator):
                  </p>
                  <div className="rounded-lg border border-line bg-bg-2 p-3 font-mono text-xs break-all text-neon">
                    {totpSetup.secret}
                  </div>
                  <p className="font-mono text-[11px] break-all text-dim">{totpSetup.otpauthUri}</p>
                  <div>
                    <label className="mb-1 block text-xs text-muted">
                      6-stelligen Code zur Bestätigung eingeben
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                      className="input-field font-mono tracking-widest"
                    />
                  </div>
                  <button type="submit" disabled={busy} className="btn-primary">
                    <KeyRound className="size-4" />
                    2FA aktivieren
                  </button>
                </form>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-muted">
                    Schütze dein Postfach zusätzlich mit einem zeitbasierten Einmalcode (TOTP).
                  </p>
                  <button type="button" onClick={start2fa} disabled={busy} className="btn-primary">
                    <Shield className="size-4" />
                    2FA einrichten
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
