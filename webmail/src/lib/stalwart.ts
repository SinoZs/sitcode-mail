import { getEnv } from "./env";

type JmapMethodCall = [string, Record<string, unknown>, string];
type JmapMethodResponse = [string, Record<string, unknown>, string];

export type StalwartDomain = {
  id: string;
  name: string;
  enable: boolean;
  description: string | null;
  dnsZoneFile?: string;
  dkimManagement?: Record<string, unknown>;
  allowRelaying?: boolean;
};

export type StalwartAccount = {
  id: string;
  "@type": "User" | "Group" | string;
  name: string;
  domainId: string;
  emailAddress: string;
  description: string | null;
  roles: { "@type": string };
  quotas: Record<string, number>;
  usedDiskQuota: number;
  aliases: Record<string, { enable?: boolean; name: string; domainId: string; description?: string | null }>;
  credentials?: Record<string, { credentialId?: string; "@type": string; expiresAt?: string | null }>;
  createdAt?: string;
  memberGroupIds?: Record<string, boolean>;
};

export type StalwartQueuedMessage = {
  id: string;
  createdAt: string;
  nextRetry: string | null;
  returnPath: string;
  recipients: Record<string, unknown>;
  receivedFromIp?: string;
  size: number;
  flags?: Record<string, boolean>;
};

export type StalwartListener = {
  id: string;
  name: string;
  protocol: string;
  bind: Record<string, boolean>;
  useTls: boolean;
  implicitTls: boolean;
};

export type StalwartAuth = {
  user: string;
  password: string;
};

function buildBasicAuth(user: string, password: string): string {
  return "Basic " + Buffer.from(`${user}:${password}`, "utf8").toString("base64");
}

async function stalwartJmap(
  methodCalls: JmapMethodCall[],
  overrideAuth?: StalwartAuth,
): Promise<JmapMethodResponse[]> {
  const env = getEnv();
  const user = overrideAuth?.user ?? env.stalwartAdminUser;
  const password = overrideAuth?.password ?? env.stalwartAdminPassword;

  if (!user || !password) {
    throw new Error("Stalwart-Management-Zugangsdaten (STALWART_ADMIN_USER/PASSWORD) fehlen.");
  }

  const res = await fetch(`${env.stalwartUrl}/jmap/`, {
    method: "POST",
    headers: {
      Authorization: buildBasicAuth(user, password),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"],
      methodCalls,
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Stalwart API Fehler (${res.status}): ${body.slice(0, 300)}`);
  }

  const json = (await res.json()) as { methodResponses?: JmapMethodResponse[] };
  return json.methodResponses ?? [];
}

export async function listDomains(auth?: StalwartAuth): Promise<StalwartDomain[]> {
  const [[, res]] = await stalwartJmap([["x:Domain/get", { ids: null }, "d1"]], auth);
  return (res.list as StalwartDomain[]) ?? [];
}

export async function getPrimaryDomain(auth?: StalwartAuth): Promise<StalwartDomain | null> {
  const env = getEnv();
  const domains = await listDomains(auth);
  return domains.find((d) => d.name.toLowerCase() === env.mailDomain.toLowerCase()) ?? domains[0] ?? null;
}

export async function listAccounts(auth?: StalwartAuth): Promise<StalwartAccount[]> {
  const [[, res]] = await stalwartJmap([["x:Account/get", { ids: null }, "a1"]], auth);
  return (res.list as StalwartAccount[]) ?? [];
}

export async function getAccountByEmail(email: string, auth?: StalwartAuth): Promise<StalwartAccount | null> {
  const accounts = await listAccounts(auth);
  const lower = email.toLowerCase();
  return accounts.find((a) => a.emailAddress?.toLowerCase() === lower) ?? null;
}

export async function isAccountAdmin(
  email: string,
  password?: string,
  options?: { allowEnvFallback?: boolean },
): Promise<{ isAdmin: boolean; displayName: string }> {
  const allowEnvFallback = options?.allowEnvFallback ?? true;
  // Zuerst mit den eigenen Login-Zugangsdaten des Nutzers gegen Stalwart prüfen
  // (funktioniert dauerhaft, auch nach persönlichen Passwortänderungen)
  if (password) {
    try {
      const acc = await getAccountByEmail(email, { user: email, password });
      if (acc) {
        const roleType = acc.roles?.["@type"] || "User";
        return {
          isAdmin: roleType === "Admin" || roleType === "SystemAdmin" || roleType === "SuperAdmin",
          displayName: acc.description || acc.name || email,
        };
      }
    } catch {
      // Reguläre Benutzer haben keinen Zugriff auf x:Account/get -> optionaler Fallback auf Env-Admin
    }
  }
  if (!allowEnvFallback) {
    return { isAdmin: false, displayName: email.split("@")[0] || email };
  }
  try {
    const acc = await getAccountByEmail(email);
    if (!acc) return { isAdmin: false, displayName: email.split("@")[0] || email };
    const roleType = acc.roles?.["@type"] || "User";
    return {
      isAdmin: roleType === "Admin" || roleType === "SystemAdmin" || roleType === "SuperAdmin",
      displayName: acc.description || acc.name || email,
    };
  } catch {
    return { isAdmin: false, displayName: email.split("@")[0] || email };
  }
}

export async function createMailboxAccount(
  params: {
    localPart: string;
    password: string;
    displayName?: string;
    isAdmin?: boolean;
    quotaMb?: number;
    aliases?: string[];
  },
  auth?: StalwartAuth,
): Promise<StalwartAccount> {
  const domain = await getPrimaryDomain(auth);
  if (!domain) throw new Error("Keine Hauptdomain in Stalwart konfiguriert.");

  const aliasesObj: Record<string, { name: string; domainId: string; enable: boolean }> = {};
  (params.aliases || []).forEach((alias, idx) => {
    const local = alias.includes("@") ? alias.split("@")[0] : alias;
    if (local.trim()) {
      aliasesObj[String(idx)] = { name: local.trim().toLowerCase(), domainId: domain.id, enable: true };
    }
  });

  const quotas: Record<string, number> = {};
  if (params.quotaMb && params.quotaMb > 0) {
    quotas.maxDiskQuota = params.quotaMb * 1024 * 1024;
  }

  const [[, res]] = await stalwartJmap(
    [
      [
        "x:Account/set",
        {
          create: {
            newAcc: {
              "@type": "User",
              name: params.localPart.trim().toLowerCase(),
              domainId: domain.id,
              description: params.displayName?.trim() || null,
              roles: { "@type": params.isAdmin ? "Admin" : "User" },
              credentials: {
                0: {
                  "@type": "Password",
                  secret: params.password,
                },
              },
              aliases: aliasesObj,
              quotas,
            },
          },
        },
        "c1",
      ],
    ],
    auth,
  );

  const notCreated = res.notCreated as Record<string, { description?: string }> | undefined;
  if (notCreated?.newAcc) {
    throw new Error(notCreated.newAcc.description || "Konto konnte nicht erstellt werden.");
  }

  const created = res.created as Record<string, { id: string }> | undefined;
  const id = created?.newAcc?.id;
  if (!id) throw new Error("Keine Konto-ID von Stalwart erhalten.");

  const [[, fetched]] = await stalwartJmap([["x:Account/get", { ids: [id] }, "g1"]], auth);
  const list = (fetched.list as StalwartAccount[]) ?? [];
  return list[0];
}

export async function updateMailboxAccount(
  id: string,
  patch: {
    displayName?: string;
    isAdmin?: boolean;
    quotaMb?: number | null;
    aliases?: string[];
    newPassword?: string;
    disabled?: boolean;
  },
  auth?: StalwartAuth,
): Promise<void> {
  const domain = await getPrimaryDomain(auth);
  if (!domain) throw new Error("Keine Hauptdomain gefunden.");

  const updateBody: Record<string, unknown> = {};

  if (patch.displayName !== undefined) {
    updateBody.description = patch.displayName.trim() || null;
  }

  if (patch.isAdmin !== undefined) {
    updateBody.roles = { "@type": patch.isAdmin ? "Admin" : "User" };
  }

  if (patch.quotaMb !== undefined) {
    updateBody.quotas =
      patch.quotaMb && patch.quotaMb > 0 ? { maxDiskQuota: patch.quotaMb * 1024 * 1024 } : {};
  }

  if (patch.aliases !== undefined) {
    const aliasesObj: Record<string, { name: string; domainId: string; enable: boolean }> = {};
    patch.aliases.forEach((alias, idx) => {
      const local = alias.includes("@") ? alias.split("@")[0] : alias;
      if (local.trim()) {
        aliasesObj[String(idx)] = {
          name: local.trim().toLowerCase(),
          domainId: domain.id,
          enable: true,
        };
      }
    });
    updateBody.aliases = aliasesObj;
  }

  if (patch.newPassword) {
    updateBody.credentials = {
      0: {
        "@type": "Password",
        secret: patch.newPassword,
      },
    };
  }

  if (patch.disabled === true) {
    // Deaktivierung durch Entfernen der Login-Credentials bzw. Ablaufdatum in der Vergangenheit
    updateBody.credentials = {};
  }

  const [[, res]] = await stalwartJmap(
    [["x:Account/set", { update: { [id]: updateBody } }, "u1"]],
    auth,
  );

  const notUpdated = res.notUpdated as Record<string, { description?: string }> | undefined;
  if (notUpdated?.[id]) {
    throw new Error(notUpdated[id].description || "Konto konnte nicht aktualisiert werden.");
  }
}

export async function deleteMailboxAccount(id: string, auth?: StalwartAuth): Promise<void> {
  const [[, res]] = await stalwartJmap([["x:Account/set", { destroy: [id] }, "d1"]], auth);
  const notDestroyed = res.notDestroyed as Record<string, { description?: string }> | undefined;
  if (notDestroyed?.[id]) {
    throw new Error(notDestroyed[id].description || "Konto konnte nicht gelöscht werden.");
  }
}

export async function createOrUpdateForwardingGroup(
  sourceLocalPart: string,
  description: string,
  existingGroupId?: string | null,
  auth?: StalwartAuth,
): Promise<string> {
  const domain = await getPrimaryDomain(auth);
  if (!domain) throw new Error("Keine Hauptdomain gefunden.");

  if (existingGroupId) {
    await stalwartJmap(
      [
        [
          "x:Account/set",
          {
            update: {
              [existingGroupId]: {
                description,
              },
            },
          },
          "g_upd",
        ],
      ],
      auth,
    );
    return existingGroupId;
  }

  const [[, res]] = await stalwartJmap(
    [
      [
        "x:Account/set",
        {
          create: {
            fwd1: {
              "@type": "Group",
              name: sourceLocalPart.trim().toLowerCase(),
              domainId: domain.id,
              description,
            },
          },
        },
        "g_new",
      ],
    ],
    auth,
  );

  const created = res.created as Record<string, { id: string }> | undefined;
  return created?.fwd1?.id || "";
}

export async function listQueuedMessages(auth?: StalwartAuth): Promise<StalwartQueuedMessage[]> {
  const [[, res]] = await stalwartJmap([["x:QueuedMessage/get", { ids: null }, "q1"]], auth);
  return (res.list as StalwartQueuedMessage[]) ?? [];
}

export async function deleteQueuedMessage(id: string, auth?: StalwartAuth): Promise<void> {
  await stalwartJmap([["x:QueuedMessage/set", { destroy: [id] }, "qd1"]], auth);
}

export async function getServerStatus(auth?: StalwartAuth) {
  const responses = await stalwartJmap(
    [
      ["x:NetworkListener/get", { ids: null }, "l1"],
      ["x:Domain/get", { ids: null }, "d1"],
      ["x:Account/get", { ids: null }, "a1"],
      ["x:QueuedMessage/get", { ids: null }, "q1"],
    ],
    auth,
  );

  const listeners = (responses[0]?.[1]?.list as StalwartListener[]) ?? [];
  const domains = (responses[1]?.[1]?.list as StalwartDomain[]) ?? [];
  const accounts = (responses[2]?.[1]?.list as StalwartAccount[]) ?? [];
  const queue = (responses[3]?.[1]?.list as StalwartQueuedMessage[]) ?? [];

  const totalStorageBytes = accounts.reduce((sum, acc) => sum + (acc.usedDiskQuota || 0), 0);
  const deliveryErrors = queue.filter((q) => {
    const recips = Object.values(q.recipients || {}) as Array<{ status?: string; error?: string }>;
    return recips.some((r) => Boolean(r?.error) || r?.status === "failed");
  });

  return {
    online: true,
    listeners,
    domains,
    accountCount: accounts.filter((a) => a["@type"] === "User").length,
    groupCount: accounts.filter((a) => a["@type"] === "Group").length,
    queueCount: queue.length,
    deliveryErrorCount: deliveryErrors.length,
    totalStorageBytes,
    primaryDomain: domains[0] ?? null,
  };
}
