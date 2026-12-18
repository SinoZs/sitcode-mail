import dns from "dns/promises";
import { getEnv } from "./env";

export type DnsCheckItem = {
  id: string;
  label: string;
  recordType: string;
  host: string;
  expected: string;
  actual: string[];
  status: "ok" | "warn" | "missing";
  hint: string;
};

async function safeResolve<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

export async function runDnsChecks(): Promise<DnsCheckItem[]> {
  const env = getEnv();
  const domain = env.mailDomain;
  const mailHost = env.mailHostname;
  const ip = env.serverPublicIp;

  const items: DnsCheckItem[] = [];

  // 1. A-Record für mail.sitcode.de (und prüfen ob CNAME statt A!)
  const cnameRecords = await safeResolve(() => dns.resolveCname(mailHost));
  const aRecords = await safeResolve(() => dns.resolve4(mailHost));
  const isCname = Boolean(cnameRecords && cnameRecords.length > 0);
  const hasMatchingIp = Boolean(aRecords && aRecords.includes(ip));

  items.push({
    id: "a-record",
    label: "A-Record (Mailserver)",
    recordType: "A",
    host: mailHost,
    expected: ip,
    actual: isCname ? [`CNAME -> ${cnameRecords!.join(", ")}`, ...(aRecords || [])] : aRecords || [],
    status: hasMatchingIp && !isCname ? "ok" : hasMatchingIp && isCname ? "warn" : "missing",
    hint: isCname
      ? `${mailHost} ist als CNAME gesetzt. Für MX-Records muss ein eigener A-Record auf ${ip} existieren.`
      : hasMatchingIp
        ? "Korrekt auf Server-IP gesetzt."
        : `A-Record ${mailHost} -> ${ip} bei Strato anlegen.`,
  });

  // 2. MX-Record für sitcode.de
  const mxRecords = await safeResolve(() => dns.resolveMx(domain));
  const mxStrings = (mxRecords || [])
    .sort((a, b) => a.priority - b.priority)
    .map((m) => `${m.priority} ${m.exchange}`);
  const mxOk = Boolean(
    mxRecords?.some((m) => m.exchange.toLowerCase().replace(/\.$/, "") === mailHost.toLowerCase()),
  );

  items.push({
    id: "mx-record",
    label: "MX-Record (E-Mail-Empfang)",
    recordType: "MX",
    host: domain,
    expected: `10 ${mailHost}`,
    actual: mxStrings,
    status: mxOk ? "ok" : "missing",
    hint: mxOk
      ? "Eingehende E-Mails werden korrekt an den Mailserver geleitet."
      : `MX-Record mit Priorität 10 und Ziel ${mailHost} für ${domain} anlegen.`,
  });

  // 3. SPF (TXT)
  const txtRecords = (await safeResolve(() => dns.resolveTxt(domain))) || [];
  const flatTxt = txtRecords.map((chunks) => chunks.join(""));
  const spfRecords = flatTxt.filter((t) => t.toLowerCase().startsWith("v=spf1"));
  const spfOk = spfRecords.length === 1 && (spfRecords[0].includes("mx") || spfRecords[0].includes(ip));

  items.push({
    id: "spf",
    label: "SPF (Absenderprüfung)",
    recordType: "TXT",
    host: domain,
    expected: `v=spf1 mx ip4:${ip} -all`,
    actual: spfRecords,
    status: spfOk ? "ok" : spfRecords.length > 0 ? "warn" : "missing",
    hint: spfOk
      ? "SPF-Eintrag aktiv."
      : `Genau einen SPF-TXT-Eintrag setzen: v=spf1 mx ip4:${ip} -all`,
  });

  // 4. DMARC (TXT)
  const dmarcHost = `_dmarc.${domain}`;
  const dmarcTxt = ((await safeResolve(() => dns.resolveTxt(dmarcHost))) || []).map((c) => c.join(""));
  const dmarcOk = dmarcTxt.some((t) => t.toLowerCase().startsWith("v=dmarc1"));

  items.push({
    id: "dmarc",
    label: "DMARC (Richtlinie & Reports)",
    recordType: "TXT",
    host: dmarcHost,
    expected: `v=DMARC1; p=quarantine; rua=mailto:postmaster@${domain}; adkim=s; aspf=s`,
    actual: dmarcTxt,
    status: dmarcOk ? "ok" : "missing",
    hint: dmarcOk
      ? "DMARC-Richtlinie gefunden."
      : `TXT-Record für ${dmarcHost} anlegen (starte mit p=quarantine, später p=reject).`,
  });

  // 5. PTR / Reverse DNS
  const ptrRecords = (await safeResolve(() => dns.reverse(ip))) || [];
  const ptrOk = ptrRecords.some((p) => p.toLowerCase().replace(/\.$/, "") === mailHost.toLowerCase());

  items.push({
    id: "ptr",
    label: "PTR / Reverse DNS",
    recordType: "PTR",
    host: ip,
    expected: mailHost,
    actual: ptrRecords,
    status: ptrOk ? "ok" : "missing",
    hint: ptrOk
      ? "Reverse DNS zeigt auf den Mailserver-Hostname."
      : `Im Strato ServerLogin den rDNS/PTR-Eintrag für ${ip} auf ${mailHost} setzen.`,
  });

  // 6. MTA-STS (Optional)
  const mtaStsHost = `_mta-sts.${domain}`;
  const mtaStsTxt = ((await safeResolve(() => dns.resolveTxt(mtaStsHost))) || []).map((c) => c.join(""));
  const mtaStsOk = mtaStsTxt.some((t) => t.startsWith("v=STSv1"));

  items.push({
    id: "mta-sts",
    label: "MTA-STS (Optional)",
    recordType: "TXT",
    host: mtaStsHost,
    expected: "v=STSv1; id=20261218",
    actual: mtaStsTxt,
    status: mtaStsOk ? "ok" : "warn",
    hint: mtaStsOk ? "MTA-STS aktiv." : "Optional für erzwungene TLS-Zustellung.",
  });

  // 7. TLS-RPT (Optional)
  const tlsRptHost = `_smtp._tls.${domain}`;
  const tlsRptTxt = ((await safeResolve(() => dns.resolveTxt(tlsRptHost))) || []).map((c) => c.join(""));
  const tlsRptOk = tlsRptTxt.some((t) => t.startsWith("v=TLSRPTv1"));

  items.push({
    id: "tls-rpt",
    label: "TLS-RPT (Optional)",
    recordType: "TXT",
    host: tlsRptHost,
    expected: `v=TLSRPTv1; rua=mailto:postmaster@${domain}`,
    actual: tlsRptTxt,
    status: tlsRptOk ? "ok" : "warn",
    hint: tlsRptOk ? "TLS-RPT aktiv." : "Optional für TLS-Fehlerberichte.",
  });

  return items;
}
