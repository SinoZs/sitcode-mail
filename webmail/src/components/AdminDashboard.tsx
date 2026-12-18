"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Forward,
  Globe,
  HardDrive,
  KeyRound,
  ListChecks,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import { SitcodeMailLogo } from "./Logo";
import { useTheme } from "./ThemeProvider";
import { apiFetch } from "@/lib/client-api";
import type { DnsCheckItem } from "@/lib/dns-check";

type AdminAccount = {
  id: string;
  name: string;
  emailAddress: string;
  description: string;
  isAdmin: boolean;
  disabled: boolean;
  usedDiskQuota: number;
  diskQuota: number | null;
  aliases: string[];
  createdAt: string | null;
};

type ForwardingRule = {
  id: number;
  sourceEmail: string;
  targetEmails: string[];
  enabled: boolean;
  updatedAt: string;
};

type QueuedMessage = {
  id: string;
  createdAt: string;
  nextRetry: string | null;
  returnPath: string;
  recipients: Record<string, { status?: string; error?: string }>;
  size: number;
};

type ServerStatusData = {
  online: boolean;
  mailDomain: string;
  mailHostname: string;
  accountCount: number;
  groupCount: number;
  queueCount: number;
  deliveryErrorCount: number;
  totalStorageBytes: number;
  listeners: Array<{ id: string; name: string; protocol: string; bind: Record<string, boolean>; useTls: boolean }>;
  spamStats: {
    filterActive: boolean;
    junkMessagesAdminMailbox: number;
    dkimAutomatic: boolean;
    openRelayBlocked: boolean;
  };
  auditLogs: Array<{
    id: number;
    actorEmail: string;
    action: string;
    target: string | null;
    createdAt: string;
  }>;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function AdminDashboard({ adminEmail }: { adminEmail: string }) {
  const { theme, toggleTheme } = useTheme();
  const [tab, setTab] = useState<"accounts" | "forwarding" | "queue" | "dns" | "status">("accounts");

  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [forwarding, setForwarding] = useState<ForwardingRule[]>([]);
  const [queue, setQueue] = useState<QueuedMessage[]>([]);
  const [status, setStatus] = useState<ServerStatusData | null>(null);
  const [dnsChecks, setDnsChecks] = useState<DnsCheckItem[]>([]);
  const [dnsZoneFile, setDnsZoneFile] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Neues Postfach Formular
  const [newLocal, setNewLocal] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newQuotaMb, setNewQuotaMb] = useState("2048");
  const [newAliases, setNewAliases] = useState("");
  const [newIsAdmin, setNewIsAdmin] = useState(false);

  // Neue Weiterleitung Formular
  const [fwdSource, setFwdSource] = useState("");
  const [fwdTargets, setFwdTargets] = useState("");

  // Inline-Aktion (Passwort-Reset / Aliasse / Quota)
  const [editingAccount, setEditingAccount] = useState<AdminAccount | null>(null);
  const [editPassword, setEditPassword] = useState("");
  const [editQuotaMb, setEditQuotaMb] = useState("");
  const [editAliases, setEditAliases] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [accRes, fwdRes, qRes, stRes] = await Promise.all([
      apiFetch<{ accounts: AdminAccount[] }>("/api/admin/accounts"),
      apiFetch<{ rules: ForwardingRule[] }>("/api/admin/forwarding"),
      apiFetch<{ queue: QueuedMessage[] }>("/api/admin/queue"),
      apiFetch<ServerStatusData>("/api/admin/status"),
    ]);
    if (accRes.ok) setAccounts(accRes.data.accounts || []);
    if (fwdRes.ok) setForwarding(fwdRes.data.rules || []);
    if (qRes.ok) setQueue(qRes.data.queue || []);
    if (stRes.ok) setStatus(stRes.data);
    setLoading(false);
  }, []);

  const loadDns = useCallback(async () => {
    const res = await apiFetch<{ checks: DnsCheckItem[]; dnsZoneFile: string | null }>(
      "/api/admin/dns-check",
    );
    if (res.ok) {
      setDnsChecks(res.data.checks || []);
      setDnsZoneFile(res.data.dnsZoneFile || null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [accRes, fwdRes, qRes, stRes, dnsRes] = await Promise.all([
        apiFetch<{ accounts: AdminAccount[] }>("/api/admin/accounts"),
        apiFetch<{ rules: ForwardingRule[] }>("/api/admin/forwarding"),
        apiFetch<{ queue: QueuedMessage[] }>("/api/admin/queue"),
        apiFetch<ServerStatusData>("/api/admin/status"),
        apiFetch<{ checks: DnsCheckItem[]; dnsZoneFile: string | null }>("/api/admin/dns-check"),
      ]);
      if (cancelled) return;
      if (accRes.ok) setAccounts(accRes.data.accounts || []);
      if (fwdRes.ok) setForwarding(fwdRes.data.rules || []);
      if (qRes.ok) setQueue(qRes.data.queue || []);
      if (stRes.ok) setStatus(stRes.data);
      if (dnsRes.ok) {
        setDnsChecks(dnsRes.data.checks || []);
        setDnsZoneFile(dnsRes.data.dnsZoneFile || null);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const aliases = newAliases
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await apiFetch("/api/admin/accounts", {
      method: "POST",
      body: JSON.stringify({
        localPart: newLocal.trim(),
        displayName: newName.trim(),
        password: newPassword,
        quotaMb: Number.parseInt(newQuotaMb, 10) || 0,
        aliases,
        isAdmin: newIsAdmin,
      }),
    });
    if (res.ok) {
      setNewLocal("");
      setNewName("");
      setNewPassword("");
      setNewAliases("");
      setNewIsAdmin(false);
      setNotice({ type: "ok", text: "Postfach erfolgreich erstellt." });
      loadAll();
    } else {
      setNotice({ type: "err", text: res.data.error || "Erstellung fehlgeschlagen." });
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAccount) return;
    setNotice(null);
    const patch: Record<string, unknown> = {
      quotaMb: editQuotaMb ? Number.parseInt(editQuotaMb, 10) : 0,
      aliases: editAliases
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    };
    if (editPassword.trim()) patch.newPassword = editPassword.trim();

    const res = await apiFetch(`/api/admin/accounts/${editingAccount.id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      setEditingAccount(null);
      setEditPassword("");
      setNotice({ type: "ok", text: "Postfach aktualisiert." });
      loadAll();
    } else {
      setNotice({ type: "err", text: res.data.error || "Aktualisierung fehlgeschlagen." });
    }
  }

  async function handleDisableAccount(acc: AdminAccount) {
    setNotice(null);
    const res = await apiFetch(`/api/admin/accounts/${acc.id}`, {
      method: "PATCH",
      body: JSON.stringify({ disabled: true }),
    });
    if (res.ok) {
      setNotice({ type: "ok", text: `Postfach ${acc.emailAddress} wurde deaktiviert.` });
      loadAll();
    } else {
      setNotice({ type: "err", text: res.data.error || "Deaktivierung fehlgeschlagen." });
    }
  }

  async function handleDeleteAccount(acc: AdminAccount) {
    if (!confirm(`Postfach ${acc.emailAddress} wirklich dauerhaft löschen?`)) return;
    setNotice(null);
    const res = await apiFetch(`/api/admin/accounts/${acc.id}`, { method: "DELETE" });
    if (res.ok) {
      setNotice({ type: "ok", text: `Postfach ${acc.emailAddress} gelöscht.` });
      loadAll();
    } else {
      setNotice({ type: "err", text: res.data.error || "Löschen fehlgeschlagen." });
    }
  }

  async function handleCreateForwarding(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const targetEmails = fwdTargets
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await apiFetch<{ rules: ForwardingRule[] }>("/api/admin/forwarding", {
      method: "POST",
      body: JSON.stringify({
        sourceLocalPart: fwdSource.trim(),
        targetEmails,
        enabled: true,
      }),
    });
    if (res.ok) {
      setForwarding(res.data.rules || []);
      setFwdSource("");
      setFwdTargets("");
      setNotice({ type: "ok", text: "Weiterleitung gespeichert." });
    } else {
      setNotice({ type: "err", text: res.data.error || "Fehler beim Speichern." });
    }
  }

  async function handleDeleteForwarding(id: number) {
    const res = await apiFetch<{ rules: ForwardingRule[] }>("/api/admin/forwarding", {
      method: "DELETE",
      body: JSON.stringify({ id }),
    });
    if (res.ok) setForwarding(res.data.rules || []);
  }

  async function handleDeleteQueueItem(id: string) {
    const res = await apiFetch("/api/admin/queue", {
      method: "DELETE",
      body: JSON.stringify({ id }),
    });
    if (res.ok) {
      setQueue((prev) => prev.filter((q) => q.id !== id));
    }
  }

  return (
    <div className="min-h-dvh bg-bg text-fg">
      <header className="sticky top-0 z-30 border-b border-line bg-bg-2/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <SitcodeMailLogo />
            <span className="hidden rounded-md border border-neon/30 bg-neon/10 px-2.5 py-0.5 font-mono text-xs text-neon sm:inline-block">
              Administration
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden font-mono text-xs text-dim md:inline">{adminEmail}</span>
            <button
              type="button"
              onClick={() => {
                loadAll();
                loadDns();
              }}
              className="btn-secondary size-9 p-0"
              title="Aktualisieren"
            >
              <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="btn-secondary size-9 p-0"
              title="Farbschema wechseln"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
            <Link href="/mail" className="btn-secondary text-xs">
              <ArrowLeft className="size-3.5" />
              Webmail
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* KPI-Karten */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="panel p-4">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Serverstatus</span>
              <Server className="size-4 text-neon" />
            </div>
            <p className="mt-2 font-mono text-lg font-semibold text-neon">
              {status?.online ? "Online" : "Prüfe…"}
            </p>
            <p className="mt-0.5 text-[11px] text-dim">{status?.mailHostname || "mail.sitcode.de"}</p>
          </div>

          <div className="panel p-4">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Postfächer</span>
              <Users className="size-4 text-neon" />
            </div>
            <p className="mt-2 font-mono text-lg font-semibold text-fg">
              {status?.accountCount ?? accounts.length}
            </p>
            <p className="mt-0.5 text-[11px] text-dim">
              {status?.groupCount ?? 0} Gruppen / Weiterleitungen
            </p>
          </div>

          <div className="panel p-4">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Speicherverbrauch</span>
              <HardDrive className="size-4 text-neon" />
            </div>
            <p className="mt-2 font-mono text-lg font-semibold text-fg">
              {formatBytes(status?.totalStorageBytes ?? 0)}
            </p>
            <p className="mt-0.5 text-[11px] text-dim">Persistentes Stalwart-Volume</p>
          </div>

          <div className="panel p-4">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>Warteschlange / Fehler</span>
              <Activity className="size-4 text-neon" />
            </div>
            <p className="mt-2 font-mono text-lg font-semibold text-fg">
              {status?.queueCount ?? 0} /{" "}
              <span className={(status?.deliveryErrorCount ?? 0) > 0 ? "text-danger" : "text-neon"}>
                {status?.deliveryErrorCount ?? 0}
              </span>
            </p>
            <p className="mt-0.5 text-[11px] text-dim">
              Spam-Filter aktiv · Open Relay blockiert
            </p>
          </div>
        </div>

        {notice && (
          <div
            className={`rounded-lg border px-4 py-2.5 text-xs ${
              notice.type === "ok"
                ? "border-neon/40 bg-neon/10 text-neon"
                : "border-danger/40 bg-danger/10 text-danger"
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-line pb-2">
          {[
            { id: "accounts" as const, label: "Postfächer & Aliasse", icon: Users },
            { id: "forwarding" as const, label: "Weiterleitungen", icon: Forward },
            { id: "queue" as const, label: `Warteschlange (${queue.length})`, icon: ListChecks },
            { id: "dns" as const, label: "DNS-Prüfung", icon: Globe },
            { id: "status" as const, label: "Status, Spam & Logs", icon: ShieldCheck },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-neon/15 text-neon border border-neon/40"
                    : "text-muted hover:bg-card hover:text-fg"
                }`}
              >
                <Icon className="size-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: Postfächer */}
        {tab === "accounts" && (
          <div className="grid gap-6 lg:grid-cols-3">
            <form onSubmit={handleCreateAccount} className="panel space-y-3 p-5">
              <h2 className="flex items-center gap-2 font-mono text-sm font-semibold text-fg">
                <Plus className="size-4 text-neon" />
                Neues Postfach anlegen
              </h2>
              <div>
                <label className="mb-1 block text-xs text-muted">
                  Benutzername (vor @{status?.mailDomain || "sitcode.de"})
                </label>
                <input
                  type="text"
                  required
                  placeholder="kontakt"
                  value={newLocal}
                  onChange={(e) => setNewLocal(e.target.value)}
                  className="input-field"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Anzeigename</label>
                <input
                  type="text"
                  placeholder="Max Mustermann"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="input-field"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Initiales Passwort (min. 10 Zeichen)</label>
                <input
                  type="password"
                  required
                  minLength={10}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="input-field"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-muted">Speicherlimit (MB)</label>
                  <input
                    type="number"
                    min={0}
                    value={newQuotaMb}
                    onChange={(e) => setNewQuotaMb(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs text-fg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newIsAdmin}
                      onChange={(e) => setNewIsAdmin(e.target.checked)}
                    />
                    Admin-Rechte
                  </label>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Aliasse (kommagetrennt)</label>
                <input
                  type="text"
                  placeholder="info, support"
                  value={newAliases}
                  onChange={(e) => setNewAliases(e.target.value)}
                  className="input-field"
                />
              </div>
              <button type="submit" className="btn-primary w-full">
                Postfach erstellen
              </button>
            </form>

            <div className="panel overflow-hidden lg:col-span-2">
              <div className="border-b border-line-soft px-5 py-3.5">
                <h2 className="font-mono text-sm font-semibold">Bestehende Postfächer</h2>
              </div>
              <div className="divide-y divide-line-soft">
                {accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-fg">{acc.emailAddress}</span>
                        {acc.isAdmin && (
                          <span className="rounded bg-neon/15 px-1.5 py-0.5 font-mono text-[10px] text-neon">
                            ADMIN
                          </span>
                        )}
                        {acc.disabled && (
                          <span className="rounded bg-danger/15 px-1.5 py-0.5 font-mono text-[10px] text-danger">
                            DEAKTIVIERT
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted">
                        {acc.description || "Kein Name"} · Belegt: {formatBytes(acc.usedDiskQuota)}
                        {acc.diskQuota ? ` / ${formatBytes(acc.diskQuota)}` : " (Unbegrenzt)"}
                      </p>
                      {acc.aliases.length > 0 && (
                        <p className="mt-0.5 font-mono text-[11px] text-dim">
                          Aliasse: {acc.aliases.join(", ")}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAccount(acc);
                          setEditQuotaMb(acc.diskQuota ? String(Math.round(acc.diskQuota / 1024 / 1024)) : "0");
                          setEditAliases(acc.aliases.join(", "));
                          setEditPassword("");
                        }}
                        className="btn-secondary px-2.5 py-1.5 text-xs"
                      >
                        <KeyRound className="size-3.5" />
                        Bearbeiten
                      </button>
                      {!acc.disabled && acc.emailAddress !== adminEmail && (
                        <button
                          type="button"
                          onClick={() => handleDisableAccount(acc)}
                          title="Deaktivieren"
                          className="btn-ghost size-8 p-0 hover:text-warn"
                        >
                          <UserX className="size-4" />
                        </button>
                      )}
                      {acc.emailAddress !== adminEmail && (
                        <button
                          type="button"
                          onClick={() => handleDeleteAccount(acc)}
                          title="Löschen"
                          className="btn-ghost size-8 p-0 hover:text-danger"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {editingAccount && (
                <form
                  onSubmit={handleSaveEdit}
                  className="border-t border-neon/40 bg-bg-2/80 p-5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-mono text-xs font-semibold text-neon">
                      Bearbeite {editingAccount.emailAddress}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEditingAccount(null)}
                      className="text-xs text-muted hover:text-fg"
                    >
                      Abbrechen
                    </button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs text-muted">
                        Neues Passwort (optional / Reaktivierung)
                      </label>
                      <input
                        type="password"
                        minLength={10}
                        placeholder="Leer lassen = unverändert"
                        value={editPassword}
                        onChange={(e) => setEditPassword(e.target.value)}
                        className="input-field text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-muted">Speicherlimit (MB, 0=unbegrenzt)</label>
                      <input
                        type="number"
                        min={0}
                        value={editQuotaMb}
                        onChange={(e) => setEditQuotaMb(e.target.value)}
                        className="input-field text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-muted">Aliasse (kommagetrennt)</label>
                      <input
                        type="text"
                        value={editAliases}
                        onChange={(e) => setEditAliases(e.target.value)}
                        className="input-field text-xs"
                      />
                    </div>
                  </div>
                  <button type="submit" className="btn-primary text-xs">
                    <UserCheck className="size-3.5" />
                    Änderungen speichern
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: Weiterleitungen */}
        {tab === "forwarding" && (
          <div className="grid gap-6 lg:grid-cols-3">
            <form onSubmit={handleCreateForwarding} className="panel space-y-3 p-5">
              <h2 className="font-mono text-sm font-semibold">Neue Weiterleitung</h2>
              <div>
                <label className="mb-1 block text-xs text-muted">
                  Quelladresse (vor @{status?.mailDomain || "sitcode.de"})
                </label>
                <input
                  type="text"
                  required
                  placeholder="buchhaltung"
                  value={fwdSource}
                  onChange={(e) => setFwdSource(e.target.value)}
                  className="input-field"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">Zieladressen (kommagetrennt)</label>
                <input
                  type="text"
                  required
                  placeholder="simonschanz@sitcode.de, steuer@beispiel.de"
                  value={fwdTargets}
                  onChange={(e) => setFwdTargets(e.target.value)}
                  className="input-field"
                />
              </div>
              <button type="submit" className="btn-primary w-full">
                Weiterleitung anlegen
              </button>
            </form>

            <div className="panel overflow-hidden lg:col-span-2">
              <div className="border-b border-line-soft px-5 py-3.5">
                <h2 className="font-mono text-sm font-semibold">Aktive Weiterleitungen</h2>
              </div>
              {forwarding.length === 0 ? (
                <p className="p-5 text-xs text-muted">Noch keine Weiterleitungen angelegt.</p>
              ) : (
                <div className="divide-y divide-line-soft">
                  {forwarding.map((rule) => (
                    <div key={rule.id} className="flex items-center justify-between px-5 py-3 text-sm">
                      <div>
                        <p className="font-mono font-semibold text-fg">{rule.sourceEmail}</p>
                        <p className="text-xs text-muted">→ {rule.targetEmails.join(", ")}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteForwarding(rule.id)}
                        className="btn-ghost size-8 p-0 hover:text-danger"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: Warteschlange */}
        {tab === "queue" && (
          <div className="panel overflow-hidden">
            <div className="border-b border-line-soft px-5 py-3.5">
              <h2 className="font-mono text-sm font-semibold">Mail-Warteschlange & Zustellungsfehler</h2>
            </div>
            {queue.length === 0 ? (
              <p className="p-6 text-xs text-muted">
                Keine ausstehenden Nachrichten in der Warteschlange. Alle Zustellungen sind aktuell sauber.
              </p>
            ) : (
              <div className="divide-y divide-line-soft">
                {queue.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-4 px-5 py-3 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-mono font-semibold text-fg">
                        Von: {item.returnPath || "<>"} ({formatBytes(item.size)})
                      </p>
                      <p className="text-muted">
                        Empfänger: {Object.keys(item.recipients || {}).join(", ")}
                      </p>
                      <p className="text-dim">
                        Erstellt: {new Date(item.createdAt).toLocaleString("de-DE")}
                        {item.nextRetry && ` · Nächster Versuch: ${new Date(item.nextRetry).toLocaleString("de-DE")}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteQueueItem(item.id)}
                      className="btn-danger px-2.5 py-1.5 text-xs"
                    >
                      <Trash2 className="size-3.5" />
                      Verwerfen
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: Live DNS-Prüfung */}
        {tab === "dns" && (
          <div className="space-y-5">
            <div className="panel overflow-hidden">
              <div className="flex items-center justify-between border-b border-line-soft px-5 py-3.5">
                <h2 className="font-mono text-sm font-semibold">Live-DNS-Prüfung</h2>
                <button type="button" onClick={loadDns} className="btn-secondary text-xs">
                  <RefreshCw className="size-3.5" />
                  Neu prüfen
                </button>
              </div>
              <div className="divide-y divide-line-soft">
                {dnsChecks.map((check) => (
                  <div key={check.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5 text-xs">
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex items-center gap-2">
                        {check.status === "ok" ? (
                          <CheckCircle2 className="size-4 text-neon" />
                        ) : check.status === "warn" ? (
                          <AlertTriangle className="size-4 text-warn" />
                        ) : (
                          <ShieldAlert className="size-4 text-danger" />
                        )}
                        <span className="font-semibold text-fg">{check.label}</span>
                        <span className="rounded bg-bg-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">
                          {check.recordType} · {check.host}
                        </span>
                      </div>
                      <p className="text-muted">{check.hint}</p>
                      <p className="font-mono text-[11px] text-dim">
                        Soll: <span className="text-fg">{check.expected}</span>
                      </p>
                      <p className="font-mono text-[11px] text-dim">
                        Ist: {check.actual.length > 0 ? check.actual.join(" | ") : "(nicht gesetzt)"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {dnsZoneFile && (
              <div className="panel p-5">
                <h3 className="mb-2 font-mono text-xs font-semibold text-neon">
                  Von Stalwart generierte DNS-Zone (inkl. DKIM / SRV / DMARC)
                </h3>
                <pre className="overflow-x-auto rounded-lg border border-line bg-bg-2 p-3.5 font-mono text-xs text-fg">
                  {dnsZoneFile}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: Status, Spam & Audit-Log */}
        {tab === "status" && status && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="panel p-5 space-y-4">
              <h2 className="font-mono text-sm font-semibold">Aktive Mailserver-Listener</h2>
              <div className="divide-y divide-line-soft text-xs">
                {status.listeners.map((l) => (
                  <div key={l.id} className="flex items-center justify-between py-2">
                    <span className="font-mono font-semibold text-fg">{l.name}</span>
                    <span className="font-mono text-muted">
                      {l.protocol.toUpperCase()} · {Object.keys(l.bind).join(", ")} ·{" "}
                      {l.useTls ? "TLS aktiv" : "Intern"}
                    </span>
                  </div>
                ))}
              </div>

              <div className="border-t border-line-soft pt-3 space-y-1.5 text-xs">
                <h3 className="font-mono font-semibold text-neon">Spam- & Sicherheitsstatus</h3>
                <p className="text-muted">
                  Spamfilter: <strong className="text-fg">Aktiv (Stalwart Spam-Engine)</strong>
                </p>
                <p className="text-muted">
                  DKIM-Signierung:{" "}
                  <strong className="text-fg">
                    {status.spamStats.dkimAutomatic ? "Automatisch (RSA-2048 + Ed25519)" : "Manuell"}
                  </strong>
                </p>
                <p className="text-muted">
                  Open-Relay-Schutz:{" "}
                  <strong className="text-neon">
                    {status.spamStats.openRelayBlocked ? "Aktiv (Relaying deaktiviert)" : "Prüfen"}
                  </strong>
                </p>
                <p className="text-muted">
                  Nachrichten im Spam-Ordner (Admin):{" "}
                  <strong className="text-fg">{status.spamStats.junkMessagesAdminMailbox}</strong>
                </p>
              </div>
            </div>

            <div className="panel p-5">
              <h2 className="mb-3 font-mono text-sm font-semibold">
                Datenschutzfreundliches Audit-Log (letzte 30 Ereignisse)
              </h2>
              <div className="max-h-96 space-y-2 overflow-y-auto text-xs">
                {status.auditLogs.length === 0 ? (
                  <p className="text-muted">Noch keine Einträge.</p>
                ) : (
                  status.auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-line-soft bg-bg-2/60 px-3 py-2"
                    >
                      <div>
                        <span className="font-mono font-semibold text-neon">{log.action}</span>{" "}
                        <span className="text-fg">{log.actorEmail}</span>
                        {log.target && <span className="text-muted"> → {log.target}</span>}
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-dim">{log.createdAt}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {loading && !status && (
          <div className="flex items-center justify-center py-12 text-muted">
            <Loader2 className="size-6 animate-spin" />
          </div>
        )}
      </main>
    </div>
  );
}
