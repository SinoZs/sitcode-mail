import net from "net";
import { describe, expect, it } from "vitest";
import {
  createFolder,
  deleteFolder,
  deleteMessages,
  downloadAttachment,
  getMessage,
  listFolders,
  listMessages,
  moveMessages,
  updateMessageFlags,
  verifyImapCredentials,
} from "@/lib/imap";
import { sendMail } from "@/lib/smtp";
import {
  createMailboxAccount,
  deleteMailboxAccount,
  getServerStatus,
  listAccounts,
  updateMailboxAccount,
} from "@/lib/stalwart";

const RUN_LIVE = process.env.RUN_LIVE_INTEGRATION === "1";

function testOpenRelay(host: string, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const lines: string[] = [];
    let step = 0;

    socket.setTimeout(8000);
    socket.on("timeout", () => {
      socket.destroy();
      resolve(lines.join("\n"));
    });
    socket.on("error", reject);
    socket.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      lines.push(text.trim());
      if (step === 0 && text.includes("220")) {
        step = 1;
        socket.write("EHLO relaytest.example\r\n");
      } else if (step === 1 && text.includes("250 ")) {
        step = 2;
        socket.write("MAIL FROM:<attacker@external.example>\r\n");
      } else if (step === 2) {
        step = 3;
        socket.write("RCPT TO:<victim@gmail.com>\r\n");
      } else if (step === 3) {
        step = 4;
        socket.write("QUIT\r\n");
        socket.end();
      }
    });
    socket.on("close", () => resolve(lines.join("\n")));
  });
}

describe.skipIf(!RUN_LIVE)("Live-Integrationstests gegen echten Stalwart-Mailserver", () => {
  const adminEmail = process.env.STALWART_ADMIN_USER || "simonschanz@sitcode.de";
  const adminPassword = process.env.STALWART_ADMIN_PASSWORD || "";
  const adminCreds = { email: adminEmail, password: adminPassword };

  let testUserId = "";
  const testLocalPart = `e2e-${Date.now()}`;
  const testEmail = `${testLocalPart}@sitcode.de`;
  const testPassword = "TestUserPass2026!";

  it("authentifiziert das Admin-Postfach über IMAP und lehnt falsches Passwort ab", async () => {
    expect(await verifyImapCredentials(adminEmail, adminPassword)).toBe(true);
    expect(await verifyImapCredentials(adminEmail, "FalschesPasswort123")).toBe(false);
  });

  it("erstellt ein Test-Postfach über die Stalwart Management API und legt Quota/Aliasse an", async () => {
    const acc = await createMailboxAccount({
      localPart: testLocalPart,
      password: testPassword,
      displayName: "E2E Testbenutzer",
      quotaMb: 512,
      aliases: [`alias-${testLocalPart}`],
    });
    expect(acc.emailAddress).toBe(testEmail);
    testUserId = acc.id;

    const all = await listAccounts();
    expect(all.some((a) => a.id === testUserId)).toBe(true);
    expect(await verifyImapCredentials(testEmail, testPassword)).toBe(true);
  });

  it("versendet eine E-Mail mit HTML, Tracking-Pixel und Anhang per SMTP und empfängt sie per IMAP", async () => {
    const attachmentPayload = Buffer.from("Sitcode Mail Anhang Testinhalt 2026", "utf8");
    const sent = await sendMail(adminCreds, {
      to: [testEmail],
      subject: "Sitcode E2E Integrationstest",
      html: `<p>Hallo Test!</p><img src="https://tracking.example/px.gif" alt="Tracker" /><script>alert(1)</script>`,
      attachments: [
        {
          filename: "test-dokument.txt",
          contentType: "text/plain",
          content: attachmentPayload,
        },
      ],
      displayName: "Simon Schanz",
    });
    expect(sent.messageId).toBeTruthy();

    // Kurz warten bis Stalwart lokal zugestellt hat
    await new Promise((r) => setTimeout(r, 1500));

    const testCreds = { email: testEmail, password: testPassword };
    const folders = await listFolders(testCreds);
    expect(folders.some((f) => f.path.toUpperCase() === "INBOX")).toBe(true);

    const listed = await listMessages(testCreds, "INBOX", { search: "Sitcode E2E" });
    expect(listed.messages.length).toBeGreaterThanOrEqual(1);
    const uid = listed.messages[0].uid;

    // Nachricht lesen -> XSS entfernt & Anhang bytegenau vorhanden
    const detail = await getMessage(testCreds, "INBOX", uid, { allowExternalImages: false });
    expect(detail).not.toBeNull();
    expect(detail!.html).not.toContain("<script");
    expect(detail!.html).toContain("Hallo Test!");
    expect(detail!.attachments.length).toBe(1);
    expect(detail!.attachments[0].filename).toBe("test-dokument.txt");

    // Anhang herunterladen und Inhalt bytegenau prüfen
    const downloaded = await downloadAttachment(testCreds, "INBOX", uid, 0);
    expect(downloaded?.content.toString("utf8")).toBe("Sitcode Mail Anhang Testinhalt 2026");

    // Flags, eigener Ordner, Verschieben & Löschen
    await updateMessageFlags(testCreds, "INBOX", [uid], { flagged: true, seen: false });
    await createFolder(testCreds, "Projekte");
    await moveMessages(testCreds, "INBOX", "Projekte", [uid]);
    const movedList = await listMessages(testCreds, "Projekte");
    expect(movedList.messages.length).toBe(1);

    await deleteMessages(testCreds, "Projekte", [movedList.messages[0].uid], true);
    await deleteFolder(testCreds, "Projekte");
  });

  it("blockiert Open Relay auf Port 25 für unauthentifizierte externe Empfänger", async () => {
    const smtpPort = Number.parseInt(process.env.SMTP_MTA_PORT || "25", 10);
    const smtpHost = process.env.SMTP_HOST || "127.0.0.1";
    const transcript = await testOpenRelay(smtpHost, smtpPort);
    // Stalwart muss mit 5xx (530/550/551/554) ablehnen
    expect(transcript).toMatch(/5\d\d/);
  });

  it("liefert Serverstatus, deaktiviert und löscht das Test-Postfach sauber", async () => {
    const status = await getServerStatus();
    expect(status.online).toBe(true);
    expect(status.listeners.length).toBeGreaterThanOrEqual(4);

    // Deaktivieren -> Login muss fehlschlagen
    await updateMailboxAccount(testUserId, { disabled: true });
    expect(await verifyImapCredentials(testEmail, testPassword)).toBe(false);

    // Löschen
    await deleteMailboxAccount(testUserId);
  });
});
