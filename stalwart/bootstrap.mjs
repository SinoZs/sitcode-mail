#!/usr/bin/env node
/**
 * Idempotentes Bootstrap-Skript für Stalwart v1.3+ (Sitcode Mail).
 * Legt Domain, SystemSettings, initiales Admin-Postfach und Standard-Listener an.
 *
 * Verwendung (bei laufendem Stalwart im Recovery- oder Normalmodus):
 *   STALWART_URL=http://127.0.0.1:8080 \
 *   BOOTSTRAP_USER=admin \
 *   BOOTSTRAP_PASSWORD=<recovery-pass> \
 *   MAIL_DOMAIN=sitcode.de \
 *   MAIL_HOSTNAME=mail.sitcode.de \
 *   INITIAL_ADMIN_EMAIL=simonschanz@sitcode.de \
 *   INITIAL_ADMIN_PASSWORD=<strong-password> \
 *   node stalwart/bootstrap.mjs
 */

const STALWART_URL = (process.env.STALWART_URL || "http://127.0.0.1:8080").replace(/\/$/, "");
const BOOTSTRAP_USER = process.env.BOOTSTRAP_USER || process.env.STALWART_ADMIN_USER || "admin";
const BOOTSTRAP_PASSWORD =
  process.env.BOOTSTRAP_PASSWORD || process.env.STALWART_ADMIN_PASSWORD || "";
const MAIL_DOMAIN = process.env.MAIL_DOMAIN || "sitcode.de";
const MAIL_HOSTNAME = process.env.MAIL_HOSTNAME || `mail.${MAIL_DOMAIN}`;
const INITIAL_ADMIN_EMAIL = process.env.INITIAL_ADMIN_EMAIL || `simonschanz@${MAIL_DOMAIN}`;
const INITIAL_ADMIN_DISPLAY_NAME = process.env.INITIAL_ADMIN_DISPLAY_NAME || "Simon Schanz";
const INITIAL_ADMIN_PASSWORD = process.env.INITIAL_ADMIN_PASSWORD || "";

if (!BOOTSTRAP_PASSWORD) {
  console.error("FEHLER: BOOTSTRAP_PASSWORD bzw. STALWART_ADMIN_PASSWORD fehlt.");
  process.exit(1);
}
if (!INITIAL_ADMIN_PASSWORD || INITIAL_ADMIN_PASSWORD.length < 10) {
  console.error("FEHLER: INITIAL_ADMIN_PASSWORD fehlt oder ist kürzer als 10 Zeichen.");
  process.exit(1);
}

const authHeader =
  "Basic " + Buffer.from(`${BOOTSTRAP_USER}:${BOOTSTRAP_PASSWORD}`, "utf8").toString("base64");

async function jmapCall(methodCalls) {
  const res = await fetch(`${STALWART_URL}/jmap/`, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"],
      methodCalls,
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Stalwart JMAP HTTP ${res.status}: ${text}`);
  }
  const data = await res.json();
  return data.methodResponses || [];
}

async function waitForStalwart(maxWaitMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    try {
      const res = await fetch(`${STALWART_URL}/jmap/`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"],
          methodCalls: [["x:Domain/get", { ids: null }, "ping"]],
        }),
      });
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Stalwart unter ${STALWART_URL} nicht erreichbar nach ${maxWaitMs}ms.`);
}

async function main() {
  console.log(`[bootstrap] Warte auf Stalwart unter ${STALWART_URL}...`);
  await waitForStalwart();

  // 1. Domain prüfen oder anlegen
  const [[, domainGet]] = await jmapCall([["x:Domain/get", { ids: null }, "d0"]]);
  let domain = (domainGet.list || []).find((d) => d.name === MAIL_DOMAIN);

  if (!domain) {
    console.log(`[bootstrap] Lege Domain ${MAIL_DOMAIN} an...`);
    const [[, created]] = await jmapCall([
      [
        "x:Domain/set",
        {
          create: {
            dom1: {
              name: MAIL_DOMAIN,
              enable: true,
              description: "Sitcode Mail Hauptdomain",
              certificateManagement: { "@type": "Manual" },
              dkimManagement: { "@type": "Automatic" },
              dnsManagement: { "@type": "Manual" },
              subAddressing: { "@type": "Enabled" },
              allowRelaying: false,
            },
          },
        },
        "d1",
      ],
    ]);
    if (created.notCreated?.dom1) {
      throw new Error(`Domain-Erstellung fehlgeschlagen: ${JSON.stringify(created.notCreated)}`);
    }
    const domainId = created.created.dom1.id;
    const [[, refetch]] = await jmapCall([["x:Domain/get", { ids: [domainId] }, "d2"]]);
    domain = refetch.list[0];
  } else {
    console.log(`[bootstrap] Domain ${MAIL_DOMAIN} existiert bereits (id=${domain.id}).`);
  }

  // 2. SystemSettings setzen (defaultHostname, defaultDomainId)
  console.log(`[bootstrap] Setze Hostname auf ${MAIL_HOSTNAME}...`);
  await jmapCall([
    [
      "x:SystemSettings/set",
      {
        update: {
          singleton: {
            defaultHostname: MAIL_HOSTNAME,
            defaultDomainId: domain.id,
          },
        },
      },
      "s1",
    ],
  ]);

  // 3. Initiales Admin-Postfach anlegen
  const [adminLocalPart] = INITIAL_ADMIN_EMAIL.split("@");
  const [[, accGet]] = await jmapCall([["x:Account/get", { ids: null }, "a0"]]);
  const existingAdmin = (accGet.list || []).find(
    (a) => a.emailAddress === INITIAL_ADMIN_EMAIL || a.name === adminLocalPart,
  );

  if (!existingAdmin) {
    console.log(`[bootstrap] Lege Admin-Postfach ${INITIAL_ADMIN_EMAIL} an...`);
    const [[, accCreated]] = await jmapCall([
      [
        "x:Account/set",
        {
          create: {
            admin1: {
              "@type": "User",
              name: adminLocalPart,
              domainId: domain.id,
              description: INITIAL_ADMIN_DISPLAY_NAME,
              roles: { "@type": "Admin" },
              credentials: {
                0: {
                  "@type": "Password",
                  secret: INITIAL_ADMIN_PASSWORD,
                },
              },
              aliases: {
                0: {
                  name: "postmaster",
                  domainId: domain.id,
                  enable: true,
                },
              },
            },
          },
        },
        "a1",
      ],
    ]);
    if (accCreated.notCreated?.admin1) {
      throw new Error(
        `Admin-Erstellung fehlgeschlagen: ${JSON.stringify(accCreated.notCreated)}`,
      );
    }
    console.log(`[bootstrap] Admin-Postfach ${INITIAL_ADMIN_EMAIL} erfolgreich angelegt.`);
  } else {
    console.log(`[bootstrap] Admin-Postfach ${INITIAL_ADMIN_EMAIL} existiert bereits.`);
  }

  // 4. Listener sicherstellen (SMTP 25, Submission 587, Submissions 465, IMAP 143, IMAPS 993, HTTP 8080)
  const [[, listGet]] = await jmapCall([["x:NetworkListener/get", { ids: null }, "l0"]]);
  const existingNames = new Set((listGet.list || []).map((l) => l.name));

  const desiredListeners = [
    { name: "smtp", bind: { "[::]:25": true }, protocol: "smtp", useTls: true, implicitTls: false },
    {
      name: "submission",
      bind: { "[::]:587": true },
      protocol: "smtp",
      useTls: true,
      implicitTls: false,
    },
    {
      name: "submissions",
      bind: { "[::]:465": true },
      protocol: "smtp",
      useTls: true,
      implicitTls: true,
    },
    { name: "imap", bind: { "[::]:143": true }, protocol: "imap", useTls: true, implicitTls: false },
    {
      name: "imaps",
      bind: { "[::]:993": true },
      protocol: "imap",
      useTls: true,
      implicitTls: true,
    },
    {
      name: "http",
      bind: { "[::]:8080": true },
      protocol: "http",
      useTls: false,
      implicitTls: false,
    },
  ];

  const createListeners = {};
  for (const listener of desiredListeners) {
    if (!existingNames.has(listener.name)) {
      createListeners[`l_${listener.name}`] = listener;
    }
  }
  if (Object.keys(createListeners).length > 0) {
    console.log(
      `[bootstrap] Lege fehlende Listener an: ${Object.keys(createListeners).join(", ")}`,
    );
    await jmapCall([["x:NetworkListener/set", { create: createListeners }, "l1"]]);
  }

  // 5. DNS-Zonenvorschlag ausgeben
  const [[, finalDomain]] = await jmapCall([["x:Domain/get", { ids: [domain.id] }, "d3"]]);
  const zoneFile = finalDomain.list?.[0]?.dnsZoneFile;
  if (zoneFile) {
    console.log("\n=== Empfohlene DNS-Einträge von Stalwart ===");
    console.log(zoneFile);
  }
  console.log("[bootstrap] Fertig.");
}

main().catch((err) => {
  console.error("[bootstrap] FEHLER:", err);
  process.exit(1);
});
