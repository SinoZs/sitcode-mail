"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bold,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Paperclip,
  Quote,
  Save,
  Send,
  Trash2,
  Underline,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/client-api";

export type ComposerInitialData = {
  to?: string;
  cc?: string;
  subject?: string;
  html?: string;
  inReplyTo?: string;
  references?: string[];
  draftUid?: number | null;
};

type ComposerModalProps = {
  open: boolean;
  initialData?: ComposerInitialData;
  signatureHtml: string;
  onClose: () => void;
  onSent: () => void;
};

export function ComposerModal({
  open,
  initialData,
  signatureHtml,
  onClose,
  onSent,
}: ComposerModalProps) {
  const [to, setTo] = useState(initialData?.to || "");
  const [cc, setCc] = useState(initialData?.cc || "");
  const [bcc, setBcc] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(Boolean(initialData?.cc));
  const [subject, setSubject] = useState(initialData?.subject || "");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [draftUid, setDraftUid] = useState<number | null>(initialData?.draftUid ?? null);
  const [draftStatus, setDraftStatus] = useState<string>("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || !editorRef.current) return;
    const baseHtml = initialData?.html || "";
    const withSig =
      signatureHtml && !baseHtml.includes(signatureHtml)
        ? `${baseHtml}<p><br/></p><div class="signature">--<br/>${signatureHtml}</div>`
        : baseHtml;
    editorRef.current.innerHTML = withSig;
  }, [open, initialData, signatureHtml]);

  // Automatisches Speichern von Entwürfen (alle 20 Sekunden bei Änderungen)
  useEffect(() => {
    if (!open) return;
    const interval = setInterval(async () => {
      const html = editorRef.current?.innerHTML || "";
      if (!to.trim() && !subject.trim() && !html.replace(/<[^>]+>/g, "").trim()) return;
      await saveDraftSilently();
    }, 20_000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, to, cc, bcc, subject, draftUid]);

  async function saveDraftSilently() {
    const html = editorRef.current?.innerHTML || "";
    const parseList = (s: string) =>
      s
        .split(/[,;]+/)
        .map((x) => x.trim())
        .filter(Boolean);

    const res = await apiFetch<{ uid?: number }>("/api/mail/drafts", {
      method: "POST",
      body: JSON.stringify({
        to: parseList(to),
        cc: parseList(cc),
        bcc: parseList(bcc),
        subject,
        html,
        previousUid: draftUid,
      }),
    });
    if (res.ok) {
      if (res.data.uid) setDraftUid(res.data.uid);
      setDraftStatus(
        `Entwurf gespeichert (${new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })})`,
      );
    }
  }

  function execFormat(cmd: string, value?: string) {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editor.contains(sel.anchorNode)) {
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(range);
    }

    document.execCommand(cmd, false, value);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!to.trim()) {
      setError("Bitte mindestens einen Empfänger eingeben.");
      return;
    }

    setSending(true);
    try {
      const form = new FormData();
      form.append("to", to.trim());
      if (cc.trim()) form.append("cc", cc.trim());
      if (bcc.trim()) form.append("bcc", bcc.trim());
      form.append("subject", subject.trim());
      form.append("html", editorRef.current?.innerHTML || "");
      if (initialData?.inReplyTo) form.append("inReplyTo", initialData.inReplyTo);
      if (initialData?.references?.length) {
        form.append("references", initialData.references.join(" "));
      }
      if (draftUid) form.append("draftUid", String(draftUid));
      for (const file of attachments) {
        form.append("attachments", file);
      }

      const res = await apiFetch("/api/mail/send", {
        method: "POST",
        body: form,
      });

      if (!res.ok) {
        setError(res.data.error || "E-Mail konnte nicht gesendet werden.");
        setSending(false);
        return;
      }

      onSent();
      onClose();
    } catch {
      setError("Netzwerkfehler beim Senden.");
    } finally {
      setSending(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Neue E-Mail verfassen"
    >
      <form
        onSubmit={handleSend}
        className="panel flex h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl sm:h-[82dvh] sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-3">
            <h2 className="font-mono text-sm font-semibold text-fg">Neue Nachricht</h2>
            {draftStatus && <span className="text-xs text-muted">{draftStatus}</span>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="btn-ghost size-8 p-0"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Empfänger & Betreff */}
        <div className="space-y-2 border-b border-line-soft px-4 py-3 text-sm">
          <div className="flex items-center gap-2">
            <label className="w-14 shrink-0 text-xs font-medium text-muted">An</label>
            <input
              type="text"
              placeholder="empfaenger@beispiel.de (mehrere mit Komma)"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="flex-1 bg-transparent py-1 text-fg outline-none placeholder:text-dim"
              required
            />
            <button
              type="button"
              onClick={() => setShowCcBcc((v) => !v)}
              className="font-mono text-xs text-neon hover:underline"
            >
              {showCcBcc ? "CC/BCC ausblenden" : "CC / BCC"}
            </button>
          </div>

          {showCcBcc && (
            <>
              <div className="flex items-center gap-2 border-t border-line-soft pt-2">
                <label className="w-14 shrink-0 text-xs font-medium text-muted">CC</label>
                <input
                  type="text"
                  placeholder="kopie@beispiel.de"
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  className="flex-1 bg-transparent py-1 text-fg outline-none placeholder:text-dim"
                />
              </div>
              <div className="flex items-center gap-2 border-t border-line-soft pt-2">
                <label className="w-14 shrink-0 text-xs font-medium text-muted">BCC</label>
                <input
                  type="text"
                  placeholder="blindkopie@beispiel.de"
                  value={bcc}
                  onChange={(e) => setBcc(e.target.value)}
                  className="flex-1 bg-transparent py-1 text-fg outline-none placeholder:text-dim"
                />
              </div>
            </>
          )}

          <div className="flex items-center gap-2 border-t border-line-soft pt-2">
            <label className="w-14 shrink-0 text-xs font-medium text-muted">Betreff</label>
            <input
              type="text"
              placeholder="Betreff eingeben"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="flex-1 bg-transparent py-1 font-medium text-fg outline-none placeholder:text-dim"
            />
          </div>
        </div>

        {/* Rich-Text-Toolbar */}
        <div className="flex flex-wrap items-center gap-1 border-b border-line-soft bg-bg-2/70 px-3 py-1.5">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat("bold")}
            title="Fett"
            className="btn-ghost size-8 p-0"
          >
            <Bold className="size-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat("italic")}
            title="Kursiv"
            className="btn-ghost size-8 p-0"
          >
            <Italic className="size-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat("underline")}
            title="Unterstrichen"
            className="btn-ghost size-8 p-0"
          >
            <Underline className="size-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat("insertUnorderedList")}
            title="Aufzählung"
            className="btn-ghost size-8 p-0"
          >
            <List className="size-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat("insertOrderedList")}
            title="Nummerierte Liste"
            className="btn-ghost size-8 p-0"
          >
            <ListOrdered className="size-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => execFormat("formatBlock", "blockquote")}
            title="Zitat"
            className="btn-ghost size-8 p-0"
          >
            <Quote className="size-4" />
          </button>
          <div className="mx-1 h-4 w-px bg-line" />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              if (files.length > 0) setAttachments((prev) => [...prev, ...files]);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-ghost text-xs"
          >
            <Paperclip className="size-3.5" />
            Anhang
          </button>
        </div>

        {/* Editor */}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          aria-label="Nachrichtentext"
          className="mail-html-body flex-1 overflow-y-auto px-4 py-3 text-sm text-fg outline-none"
        />

        {/* Anhänge */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 border-t border-line-soft bg-bg-2/50 px-4 py-2">
            {attachments.map((file, idx) => (
              <span
                key={`${file.name}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-2.5 py-1 text-xs text-fg"
              >
                <Paperclip className="size-3 text-neon" />
                <span className="max-w-44 truncate">{file.name}</span>
                <span className="text-dim">({Math.max(1, Math.round(file.size / 1024))} KB)</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Anhang entfernen"
                  className="text-muted hover:text-danger"
                >
                  <Trash2 className="size-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {error && (
          <div className="border-t border-danger/30 bg-danger/10 px-4 py-2 text-xs text-danger">
            {error}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-line px-4 py-3">
          <button type="button" onClick={saveDraftSilently} className="btn-secondary text-xs">
            <Save className="size-3.5" />
            Entwurf speichern
          </button>

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-ghost text-xs">
              Abbrechen
            </button>
            <button type="submit" disabled={sending} className="btn-primary">
              {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              Senden
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
