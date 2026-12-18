"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  CheckSquare,
  Download,
  FileEdit,
  Folder,
  FolderInput,
  FolderPlus,
  Forward,
  ImageOff,
  Inbox,
  Loader2,
  LogOut,
  Mail,
  MailOpen,
  Menu,
  Moon,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  ReplyAll,
  Search,
  Send,
  Settings,
  Shield,
  Square,
  Star,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { ComposerModal, type ComposerInitialData } from "./ComposerModal";
import { SitcodeMailLogo } from "./Logo";
import { SettingsModal } from "./SettingsModal";
import { useTheme } from "./ThemeProvider";
import { apiFetch } from "@/lib/client-api";
import type { FolderInfo, MessageDetail, MessageSummary } from "@/lib/imap";

type MailWorkspaceProps = {
  user: {
    email: string;
    displayName: string;
    role: "admin" | "user";
    totpEnabled: boolean;
    signatureHtml: string;
  };
};

const FOLDER_LABELS: Record<string, string> = {
  "\\Inbox": "Posteingang",
  "\\Drafts": "Entwürfe",
  "\\Sent": "Gesendet",
  "\\Archive": "Archiv",
  "\\Junk": "Spam",
  "\\Trash": "Papierkorb",
};

function folderLabel(folder: FolderInfo): string {
  if (folder.specialUse && FOLDER_LABELS[folder.specialUse]) {
    return FOLDER_LABELS[folder.specialUse];
  }
  return folder.name;
}

function FolderIcon({ specialUse }: { specialUse: string | null }) {
  switch (specialUse) {
    case "\\Inbox":
      return <Inbox className="size-4" />;
    case "\\Drafts":
      return <FileEdit className="size-4" />;
    case "\\Sent":
      return <Send className="size-4" />;
    case "\\Archive":
      return <Archive className="size-4" />;
    case "\\Junk":
      return <AlertTriangle className="size-4" />;
    case "\\Trash":
      return <Trash2 className="size-4" />;
    default:
      return <Folder className="size-4" />;
  }
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (sameDay) {
    return date.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

export function MailWorkspace({ user }: MailWorkspaceProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();

  const [folders, setFolders] = useState<FolderInfo[]>([]);
  const [activeFolder, setActiveFolder] = useState("INBOX");
  const [messages, setMessages] = useState<MessageSummary[]>([]);
  const [selectedUids, setSelectedUids] = useState<Set<number>>(new Set());
  const [activeMessage, setActiveMessage] = useState<MessageDetail | null>(null);
  const [allowExternalImages, setAllowExternalImages] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [loadingFolders, setLoadingFolders] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerData, setComposerData] = useState<ComposerInitialData | undefined>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [signatureHtml, setSignatureHtml] = useState(user.signatureHtml);
  const [totpEnabled, setTotpEnabled] = useState(user.totpEnabled);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);

  const loadFolders = useCallback(async () => {
    setLoadingFolders(true);
    const res = await apiFetch<{ folders: FolderInfo[] }>("/api/mail/folders");
    setLoadingFolders(false);
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    if (res.ok && res.data.folders) {
      setFolders(res.data.folders);
    }
  }, [router]);

  const loadMessages = useCallback(
    async (folder: string, q: string) => {
      setLoadingMessages(true);
      setError(null);
      const params = new URLSearchParams({ folder });
      if (q) params.set("q", q);
      const res = await apiFetch<{ messages: MessageSummary[] }>(
        `/api/mail/messages?${params.toString()}`,
      );
      setLoadingMessages(false);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        setError(res.data.error || "E-Mails konnten nicht geladen werden.");
        return;
      }
      setMessages(res.data.messages || []);
      setSelectedUids(new Set());
    },
    [router],
  );

  const openMessage = useCallback(
    async (uid: number, externalImages = false) => {
      setLoadingDetail(true);
      setAllowExternalImages(externalImages);
      const params = new URLSearchParams({ folder: activeFolder });
      if (externalImages) params.set("externalImages", "1");
      const res = await apiFetch<{ message: MessageDetail }>(
        `/api/mail/messages/${uid}?${params.toString()}`,
      );
      setLoadingDetail(false);
      if (res.ok && res.data.message) {
        setActiveMessage(res.data.message);
        setMessages((prev) => prev.map((m) => (m.uid === uid ? { ...m, seen: true } : m)));
        loadFolders();
      }
    },
    [activeFolder, loadFolders],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await apiFetch<{ folders: FolderInfo[] }>("/api/mail/folders");
      if (cancelled) return;
      setLoadingFolders(false);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok && res.data.folders) {
        setFolders(res.data.folders);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const params = new URLSearchParams({ folder: activeFolder });
      if (searchQuery) params.set("q", searchQuery);
      const res = await apiFetch<{ messages: MessageSummary[] }>(
        `/api/mail/messages?${params.toString()}`,
      );
      if (cancelled) return;
      setLoadingMessages(false);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        setError(res.data.error || "E-Mails konnten nicht geladen werden.");
        return;
      }
      setMessages(res.data.messages || []);
      setSelectedUids(new Set());
    })();
    return () => {
      cancelled = true;
    };
  }, [activeFolder, searchQuery, router]);

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    const res = await apiFetch<{ folders: FolderInfo[] }>("/api/mail/folders", {
      method: "POST",
      body: JSON.stringify({ name: newFolderName.trim() }),
    });
    if (res.ok && res.data.folders) {
      setFolders(res.data.folders);
      setNewFolderName("");
      setNewFolderOpen(false);
    } else {
      setError(res.data.error || "Ordner konnte nicht erstellt werden.");
    }
  }

  async function handleDeleteFolder(path: string) {
    const res = await apiFetch<{ folders: FolderInfo[] }>("/api/mail/folders", {
      method: "DELETE",
      body: JSON.stringify({ path }),
    });
    if (res.ok && res.data.folders) {
      setFolders(res.data.folders);
      if (activeFolder === path) setActiveFolder("INBOX");
    }
  }

  async function toggleFlag(msg: MessageSummary, e?: React.MouseEvent) {
    e?.stopPropagation();
    const next = !msg.flagged;
    setMessages((prev) => prev.map((m) => (m.uid === msg.uid ? { ...m, flagged: next } : m)));
    if (activeMessage?.uid === msg.uid) {
      setActiveMessage((prev) => (prev ? { ...prev, flagged: next } : prev));
    }
    await apiFetch(`/api/mail/messages/${msg.uid}`, {
      method: "PATCH",
      body: JSON.stringify({ folder: activeFolder, flagged: next }),
    });
  }

  async function runBulkAction(
    action: "markSeen" | "markUnseen" | "flag" | "unflag" | "move" | "delete",
    targetFolder?: string,
    explicitUids?: number[],
  ) {
    const uids = explicitUids ?? Array.from(selectedUids);
    if (uids.length === 0) return;

    const res = await apiFetch("/api/mail/messages/bulk", {
      method: "POST",
      body: JSON.stringify({ folder: activeFolder, uids, action, targetFolder }),
    });
    if (res.ok) {
      setMoveMenuOpen(false);
      if (activeMessage && uids.includes(activeMessage.uid) && (action === "move" || action === "delete")) {
        setActiveMessage(null);
      }
      await Promise.all([loadMessages(activeFolder, searchQuery), loadFolders()]);
    }
  }

  function openReply(mode: "reply" | "replyAll" | "forward") {
    if (!activeMessage) return;
    const sender = activeMessage.replyTo[0]?.address || activeMessage.from[0]?.address || "";
    const quoteHeader = `<br/><br/><blockquote><p><strong>Am ${new Date(activeMessage.date).toLocaleString("de-DE")} schrieb ${activeMessage.from[0]?.address || ""}:</strong></p>${activeMessage.html || `<p>${(activeMessage.text || "").replace(/\n/g, "<br/>")}</p>`}</blockquote>`;

    if (mode === "reply") {
      setComposerData({
        to: sender,
        subject: activeMessage.subject.startsWith("Re:")
          ? activeMessage.subject
          : `Re: ${activeMessage.subject}`,
        html: quoteHeader,
        inReplyTo: activeMessage.messageId || undefined,
        references: [...activeMessage.references, activeMessage.messageId].filter(Boolean),
      });
    } else if (mode === "replyAll") {
      const ccList = [...activeMessage.to, ...activeMessage.cc]
        .map((a) => a.address)
        .filter((addr) => addr.toLowerCase() !== user.email.toLowerCase() && addr !== sender);
      setComposerData({
        to: sender,
        cc: Array.from(new Set(ccList)).join(", "),
        subject: activeMessage.subject.startsWith("Re:")
          ? activeMessage.subject
          : `Re: ${activeMessage.subject}`,
        html: quoteHeader,
        inReplyTo: activeMessage.messageId || undefined,
        references: [...activeMessage.references, activeMessage.messageId].filter(Boolean),
      });
    } else {
      setComposerData({
        to: "",
        subject: activeMessage.subject.startsWith("Fwd:")
          ? activeMessage.subject
          : `Fwd: ${activeMessage.subject}`,
        html: quoteHeader,
      });
    }
    setComposerOpen(true);
  }

  const activeFolderObj = useMemo(
    () => folders.find((f) => f.path === activeFolder),
    [folders, activeFolder],
  );

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line-soft px-4 py-3.5">
        <SitcodeMailLogo />
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="btn-ghost size-8 p-0 lg:hidden"
          aria-label="Menü schließen"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="p-3">
        <button
          type="button"
          onClick={() => {
            setComposerData(undefined);
            setComposerOpen(true);
            setMobileMenuOpen(false);
          }}
          className="btn-primary w-full py-2.5"
        >
          <PenSquare className="size-4" />
          Neue E-Mail
        </button>
      </div>

      <nav aria-label="Ordner" className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {loadingFolders && folders.length === 0 ? (
          <div className="flex items-center justify-center py-8 text-muted">
            <Loader2 className="size-4 animate-spin" />
          </div>
        ) : (
          folders.map((folder) => {
            const active = folder.path === activeFolder;
            const isCustom = !folder.specialUse;
            return (
              <div key={folder.path} className="group flex items-center">
                <button
                  type="button"
                  onClick={() => {
                    setActiveFolder(folder.path);
                    setActiveMessage(null);
                    setLoadingMessages(true);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex flex-1 items-center justify-between rounded-lg px-3 py-2 text-sm transition ${
                    active
                      ? "bg-neon/15 font-semibold text-neon"
                      : "text-muted hover:bg-card-2 hover:text-fg"
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <FolderIcon specialUse={folder.specialUse} />
                    <span className="truncate">{folderLabel(folder)}</span>
                  </span>
                  {folder.unseen > 0 && (
                    <span className="rounded-full bg-neon/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-neon">
                      {folder.unseen}
                    </span>
                  )}
                </button>
                {isCustom && (
                  <button
                    type="button"
                    onClick={() => handleDeleteFolder(folder.path)}
                    title="Ordner löschen"
                    className="btn-ghost size-7 p-0 opacity-0 group-hover:opacity-100 hover:text-danger"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}

        <div className="pt-2">
          {newFolderOpen ? (
            <form onSubmit={handleCreateFolder} className="flex items-center gap-1 px-1">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Ordnername"
                autoFocus
                className="input-field py-1.5 text-xs"
              />
              <button type="submit" className="btn-primary px-2.5 py-1.5 text-xs">
                OK
              </button>
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="btn-ghost size-7 p-0"
              >
                <X className="size-3.5" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setNewFolderOpen(true)}
              className="btn-ghost w-full justify-start text-xs"
            >
              <FolderPlus className="size-3.5" />
              Neuer Ordner
            </button>
          )}
        </div>
      </nav>

      <div className="space-y-1 border-t border-line-soft p-3 text-xs">
        <div className="mb-2 truncate px-2 font-mono text-[11px] text-dim">{user.email}</div>
        {user.role === "admin" && (
          <Link href="/admin" className="btn-ghost w-full justify-start text-xs text-neon">
            <Shield className="size-4" />
            Administration
          </Link>
        )}
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="btn-ghost w-full justify-start text-xs"
        >
          <Settings className="size-4" />
          Einstellungen
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="btn-ghost w-full justify-start text-xs"
        >
          {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          {theme === "dark" ? "Light Mode" : "Dark Mode"}
        </button>
        <button
          type="button"
          onClick={handleLogout}
          className="btn-ghost w-full justify-start text-xs hover:text-danger"
        >
          <LogOut className="size-4" />
          Abmelden
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-bg">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-line bg-bg-2 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="w-72 border-r border-line bg-bg-2 shadow-2xl">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content (Message List + Reading Pane) */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="flex items-center gap-3 border-b border-line bg-card/70 px-3 py-2.5 backdrop-blur-md sm:px-4">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Menü öffnen"
            className="btn-ghost size-9 p-0 lg:hidden"
          >
            <Menu className="size-5" />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSearchQuery(searchInput.trim());
            }}
            className="relative flex-1 max-w-xl"
          >
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-dim" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                if (e.target.value === "") setSearchQuery("");
              }}
              placeholder={`In ${activeFolderObj ? folderLabel(activeFolderObj) : activeFolder} suchen…`}
              className="input-field py-2 pl-9 pr-3 text-xs sm:text-sm"
            />
          </form>

          <button
            type="button"
            onClick={() => {
              loadFolders();
              loadMessages(activeFolder, searchQuery);
            }}
            title="Aktualisieren"
            className="btn-secondary size-9 p-0"
          >
            <RefreshCw className={`size-4 ${loadingMessages ? "animate-spin" : ""}`} />
          </button>
        </header>

        {error && (
          <div className="border-b border-danger/40 bg-danger/10 px-4 py-2 text-xs text-danger">
            {error}
          </div>
        )}

        {/* Split View */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* E-Mail-Liste */}
          <section
            className={`${
              activeMessage ? "hidden md:flex" : "flex"
            } w-full shrink-0 flex-col border-r border-line bg-bg md:w-88 xl:w-96`}
          >
            {/* Bulk Action Bar */}
            <div className="flex items-center justify-between border-b border-line-soft px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedUids.size === messages.length && messages.length > 0) {
                      setSelectedUids(new Set());
                    } else {
                      setSelectedUids(new Set(messages.map((m) => m.uid)));
                    }
                  }}
                  aria-label="Alle auswählen"
                  className="btn-ghost size-7 p-0"
                >
                  {selectedUids.size > 0 && selectedUids.size === messages.length ? (
                    <CheckSquare className="size-4 text-neon" />
                  ) : (
                    <Square className="size-4" />
                  )}
                </button>
                <span className="font-mono font-medium text-fg">
                  {activeFolderObj ? folderLabel(activeFolderObj) : activeFolder}
                </span>
                <span className="text-dim">({messages.length})</span>
              </div>

              {selectedUids.size > 0 && (
                <div className="relative flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => runBulkAction("markSeen")}
                    title="Als gelesen markieren"
                    className="btn-ghost size-7 p-0"
                  >
                    <MailOpen className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => runBulkAction("markUnseen")}
                    title="Als ungelesen markieren"
                    className="btn-ghost size-7 p-0"
                  >
                    <Mail className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoveMenuOpen((v) => !v)}
                    title="Verschieben"
                    className="btn-ghost size-7 p-0"
                  >
                    <FolderInput className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => runBulkAction("delete")}
                    title="Löschen"
                    className="btn-ghost size-7 p-0 hover:text-danger"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                  {moveMenuOpen && (
                    <div className="panel absolute top-8 right-0 z-30 w-44 p-1 shadow-xl">
                      {folders
                        .filter((f) => f.path !== activeFolder)
                        .map((f) => (
                          <button
                            key={f.path}
                            type="button"
                            onClick={() => runBulkAction("move", f.path)}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-fg hover:bg-card-2"
                          >
                            <FolderIcon specialUse={f.specialUse} />
                            <span className="truncate">{folderLabel(f)}</span>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-line-soft">
              {loadingMessages ? (
                <div className="flex items-center justify-center py-16 text-muted">
                  <Loader2 className="size-5 animate-spin" />
                </div>
              ) : messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center text-muted">
                  <Inbox className="mb-2 size-8 text-dim" />
                  <p className="text-sm font-medium text-fg">Keine Nachrichten</p>
                  <p className="mt-1 text-xs text-dim">
                    {searchQuery ? "Keine Treffer für deine Suche." : "Dieser Ordner ist leer."}
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const selected = selectedUids.has(msg.uid);
                  const isActive = activeMessage?.uid === msg.uid;
                  const sender = msg.from[0]?.name || msg.from[0]?.address || "Unbekannt";
                  return (
                    <div
                      key={msg.uid}
                      onClick={() => openMessage(msg.uid, false)}
                      className={`flex cursor-pointer items-start gap-2.5 px-3 py-3 transition ${
                        isActive
                          ? "bg-neon/10 border-l-2 border-l-neon"
                          : "hover:bg-card/80"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedUids((prev) => {
                            const next = new Set(prev);
                            if (next.has(msg.uid)) next.delete(msg.uid);
                            else next.add(msg.uid);
                            return next;
                          });
                        }}
                        className="mt-0.5 text-muted hover:text-neon"
                        aria-label="Auswählen"
                      >
                        {selected ? (
                          <CheckSquare className="size-4 text-neon" />
                        ) : (
                          <Square className="size-4" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`truncate text-sm ${
                              msg.seen ? "text-muted" : "font-semibold text-fg"
                            }`}
                          >
                            {sender}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-dim">
                            {formatShortDate(msg.date)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <span
                            className={`truncate text-xs ${
                              msg.seen ? "text-dim" : "font-medium text-fg"
                            }`}
                          >
                            {msg.subject}
                          </span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {msg.hasAttachments && <Paperclip className="size-3 text-muted" />}
                            <button
                              type="button"
                              onClick={(e) => toggleFlag(msg, e)}
                              aria-label="Favorisieren"
                              className="text-dim hover:text-warn"
                            >
                              <Star
                                className={`size-3.5 ${
                                  msg.flagged ? "fill-warn text-warn" : ""
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Lesefenster */}
          <main
            className={`${
              activeMessage ? "flex" : "hidden md:flex"
            } min-w-0 flex-1 flex-col overflow-hidden bg-bg`}
          >
            {loadingDetail ? (
              <div className="flex flex-1 items-center justify-center text-muted">
                <Loader2 className="size-6 animate-spin" />
              </div>
            ) : !activeMessage ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center text-muted">
                <Mail className="mb-3 size-10 text-dim" />
                <p className="font-mono text-sm text-fg">Wähle eine E-Mail zum Lesen aus</p>
                <p className="mt-1 text-xs text-dim">
                  Oder verfasse über „Neue E-Mail“ eine Nachricht.
                </p>
              </div>
            ) : (
              <>
                {/* Aktionsleiste */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft bg-card/50 px-4 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setActiveMessage(null)}
                      className="btn-ghost size-8 p-0 md:hidden"
                      aria-label="Zurück zur Liste"
                    >
                      <ArrowLeft className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openReply("reply")}
                      className="btn-secondary text-xs"
                    >
                      <Reply className="size-3.5" />
                      Antworten
                    </button>
                    <button
                      type="button"
                      onClick={() => openReply("replyAll")}
                      className="btn-secondary hidden text-xs sm:inline-flex"
                    >
                      <ReplyAll className="size-3.5" />
                      Allen
                    </button>
                    <button
                      type="button"
                      onClick={() => openReply("forward")}
                      className="btn-secondary text-xs"
                    >
                      <Forward className="size-3.5" />
                      Weiterleiten
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => runBulkAction("markUnseen", undefined, [activeMessage.uid])}
                      title="Als ungelesen markieren"
                      className="btn-ghost size-8 p-0"
                    >
                      <Mail className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => runBulkAction("move", "Archive", [activeMessage.uid])}
                      title="Archivieren"
                      className="btn-ghost size-8 p-0"
                    >
                      <Archive className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => runBulkAction("delete", undefined, [activeMessage.uid])}
                      title="Löschen"
                      className="btn-ghost size-8 p-0 hover:text-danger"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>

                {/* Inhalt */}
                <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
                  <h1 className="text-xl font-semibold text-fg">{activeMessage.subject}</h1>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-line-soft pb-4 text-xs text-muted">
                    <div className="space-y-0.5">
                      <div>
                        <span className="font-semibold text-fg">
                          {activeMessage.from.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(", ")}
                        </span>
                      </div>
                      <div>
                        An:{" "}
                        {activeMessage.to.map((a) => a.address).join(", ") || "—"}
                        {activeMessage.cc.length > 0 && (
                          <> · CC: {activeMessage.cc.map((a) => a.address).join(", ")}</>
                        )}
                      </div>
                    </div>
                    <time className="font-mono text-dim">
                      {new Date(activeMessage.date).toLocaleString("de-DE")}
                    </time>
                  </div>

                  {/* Tracking-Bilder-Blocker Banner */}
                  {activeMessage.blockedExternalImages > 0 && !allowExternalImages && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-xs text-warn">
                      <span className="flex items-center gap-2">
                        <ImageOff className="size-4 shrink-0" />
                        {activeMessage.blockedExternalImages} externe Tracking-Bilder wurden aus
                        Datenschutzgründen blockiert.
                      </span>
                      <button
                        type="button"
                        onClick={() => openMessage(activeMessage.uid, true)}
                        className="font-semibold underline"
                      >
                        Externe Bilder laden
                      </button>
                    </div>
                  )}

                  {/* Anhänge */}
                  {activeMessage.attachments.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {activeMessage.attachments.map((att) => (
                        <a
                          key={att.index}
                          href={`/api/mail/attachments/${activeMessage.uid}/${att.index}?folder=${encodeURIComponent(activeFolder)}`}
                          className="inline-flex items-center gap-2 rounded-lg border border-line bg-card px-3 py-1.5 text-xs text-fg transition hover:border-neon/60"
                        >
                          <Paperclip className="size-3.5 text-neon" />
                          <span className="max-w-52 truncate">{att.filename}</span>
                          <span className="text-dim">
                            ({Math.max(1, Math.round(att.size / 1024))} KB)
                          </span>
                          <Download className="size-3.5 text-muted" />
                        </a>
                      ))}
                    </div>
                  )}

                  {/* Nachrichtenkörper */}
                  <div className="mt-5">
                    {activeMessage.html ? (
                      <div
                        className="mail-html-body text-sm text-fg"
                        dangerouslySetInnerHTML={{ __html: activeMessage.html }}
                      />
                    ) : (
                      <pre className="font-sans text-sm leading-relaxed whitespace-pre-wrap text-fg">
                        {activeMessage.text || "(Kein Inhalt)"}
                      </pre>
                    )}
                  </div>
                </div>
              </>
            )}
          </main>
        </div>
      </div>

      {composerOpen && (
        <ComposerModal
          key={`${composerData?.to || ""}-${composerData?.subject || ""}-${composerData?.inReplyTo || ""}`}
          open={composerOpen}
          initialData={composerData}
          signatureHtml={signatureHtml}
          onClose={() => setComposerOpen(false)}
          onSent={() => {
            loadFolders();
            loadMessages(activeFolder, searchQuery);
          }}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        email={user.email}
        initialSignature={signatureHtml}
        initialTotpEnabled={totpEnabled}
        onClose={() => setSettingsOpen(false)}
        onSignatureUpdated={setSignatureHtml}
        onTotpChanged={setTotpEnabled}
      />
    </div>
  );
}
