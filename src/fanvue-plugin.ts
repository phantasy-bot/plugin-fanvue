import {
  BasePlugin,
  type FanvueApiRequest,
  type FanvueApiResponse,
  type FanvueCapability,
  type FanvueConnectionSummary,
  type FanvueFinancialSyncInput,
  type FanvueFinancialSyncResult,
  type PluginConfig,
  type PluginContext,
  type PluginManifest,
} from "@phantasy/plugin-sdk";
import {
  FANVUE_DEFAULT_SCOPES,
  getFanvueRuntime,
} from "@phantasy/agent/plugin-runtime";
import { createFanvueTools } from "./fanvue-tools";
import {
  readAgentId,
  readConfig,
  type FanvuePluginConfig,
  type FanvueSyncToolInput,
  type FanvueWriteGateResult,
} from "./types";

type JsonRecord = Record<string, unknown>;

function stringValue(input: JsonRecord, key: string): string | undefined {
  return typeof input[key] === "string" && input[key].trim()
    ? input[key].trim()
    : undefined;
}

function numberValue(
  input: URLSearchParams | JsonRecord,
  key: string,
): number | undefined {
  const raw = input instanceof URLSearchParams ? input.get(key) : input[key];
  if (raw == null || (typeof raw === "string" && !raw.trim())) {
    return undefined;
  }
  const value = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function parseLedgerBound(
  input: URLSearchParams | JsonRecord,
  key: "startAt" | "endAt",
): number | undefined {
  const raw = input instanceof URLSearchParams ? input.get(key) : input[key];
  if (raw == null) return undefined;
  const normalized = typeof raw === "string" ? raw.trim() : raw;
  if (normalized === "") return undefined;
  if (typeof normalized !== "string" && typeof normalized !== "number") {
    throw new Error(`${key} must be a finite number`);
  }
  const value = typeof normalized === "number" ? normalized : Number(normalized);
  if (!Number.isFinite(value)) {
    throw new Error(`${key} must be a finite number`);
  }
  return value;
}

async function readJson(request: Request): Promise<JsonRecord> {
  const value = await request.json().catch(() => ({}));
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export class FanvuePlugin extends BasePlugin implements FanvueCapability {
  readonly name = "fanvue";
  readonly version = "0.2.0-beta";
  readonly description =
    "Automate Fanvue creator messaging and publishing while tracking revenue in the Business ledger.";

  protected readonly author = "Phantasy";
  protected readonly repository =
    "https://github.com/phantasy-bot/plugin-fanvue";
  protected readonly license = "BUSL-1.1";
  protected readonly category = "creator-business";
  protected readonly tags = [
    "fanvue",
    "creator",
    "messaging",
    "publishing",
    "revenue",
    "automation",
  ];
  protected readonly permissions = ["internet"];
  protected readonly workspace = "business" as const;
  protected readonly extensionKind = "integration" as const;
  protected readonly configSchema = {
    type: "object" as const,
    properties: {
      enabled: { type: "boolean" as const, default: true },
      connectionId: {
        type: "string" as const,
        description: "Default Fanvue connection id.",
      },
      accountKind: { type: "string" as const, enum: ["creator", "app"] },
      redirectUri: {
        type: "string" as const,
        description: "OAuth callback URI.",
      },
      scopes: { type: "array" as const, items: { type: "string" as const } },
      automation: {
        type: "string" as const,
        enum: ["manual", "approved", "auto"],
        default: "manual",
      },
    },
  };
  protected readonly dataRetention = {
    stores: [
      { name: "fanvueConnections", kind: "convex" as const, erasable: false },
      { name: "fanvueWebhookEvents", kind: "convex" as const, erasable: false },
      {
        name: "businessLedgerEvents",
        kind: "convex" as const,
        erasable: false,
      },
      {
        name: "businessLedgerRollups",
        kind: "convex" as const,
        erasable: false,
      },
    ],
    dataCategories: [
      "fan identity",
      "chat and media metadata",
      "creator revenue",
    ],
    externalServices: ["api.fanvue.com", "auth.fanvue.com"],
    retentionDefault: "persist" as const,
    erasable: false,
  };

  private agentId = "default";
  private settings: FanvuePluginConfig = {
    automation: "manual",
    accountKind: "creator",
  };

  get defaultConnectionId(): string {
    return this.settings.connectionId || "";
  }

  private requireOwner(agentId?: string): string {
    const requested = String(agentId || this.agentId).trim();
    if (!requested) throw new Error("Fanvue agent identity is required");
    if (requested !== this.agentId) {
      throw new Error("Fanvue agent identity mismatch");
    }
    return requested;
  }

  async onInit(
    agentConfig: Parameters<BasePlugin["onInit"]>[0],
    config?: PluginConfig,
  ): Promise<void> {
    await super.onInit(agentConfig, config);
    this.agentId = readAgentId(undefined, String(agentConfig.id || "default"));
    this.settings = readConfig(this.getConfig());
  }

  async onConfigUpdated(newConfig: PluginConfig): Promise<void> {
    await super.onConfigUpdated(newConfig);
    this.settings = readConfig(this.getConfig());
  }

  getManifest(): PluginManifest {
    return {
      ...super.getManifest(),
      capabilities: ["fanvue.api", "fanvue.automation", "business.ledger"],
    };
  }

  getTools() {
    return createFanvueTools(this);
  }

  async getFanvueStatus(
    agentId = this.agentId,
  ): Promise<FanvueConnectionSummary[]> {
    return await getFanvueRuntime().getFanvueStatus(this.requireOwner(agentId));
  }

  async request<T = unknown>(
    request: FanvueApiRequest,
    context?: PluginContext,
  ): Promise<FanvueApiResponse<T>> {
    return await getFanvueRuntime().request<T>(
      request,
      this.requireOwner(context?.agentId),
    );
  }

  async syncFinancials(
    input: FanvueFinancialSyncInput & { agentId?: string },
  ): Promise<FanvueFinancialSyncResult> {
    return await getFanvueRuntime().syncFinancials({
      ...input,
      agentId: this.requireOwner(input.agentId),
    });
  }

  requireAutomation(_context?: PluginContext): FanvueWriteGateResult | null {
    if (this.settings.automation === "auto") return null;
    return {
      status: "approval_required",
      message: "Fanvue write automation is not enabled for this companion.",
      automation: this.settings.automation || "manual",
    };
  }

  async syncAndRecord(input: FanvueSyncToolInput, context?: PluginContext) {
    const connectionId = input.connectionId || this.defaultConnectionId;
    if (!connectionId)
      return { status: "error", message: "A Fanvue connectionId is required." };
    const agentId = this.requireOwner(readAgentId(context, this.agentId));
    const shouldRecord = input.record !== false;
    let cursor = input.cursor;
    let pageNumber = 0;
    let totalEvents = [] as FanvueFinancialSyncResult["events"];
    let inserted = 0;
    const ids: string[] = [];
    try {
      for (; pageNumber < 100; pageNumber += 1) {
        const result = await this.syncFinancials({ connectionId, accountKind: input.accountKind || this.settings.accountKind || "creator", startDate: input.startDate, endDate: input.endDate, cursor, size: input.size, agentId });
        totalEvents = totalEvents.concat(result.events);
        if (shouldRecord && result.events.length) {
          const recorded = await getFanvueRuntime().recordLedger(agentId, result.events);
          inserted += recorded.inserted;
          ids.push(...recorded.ids);
        }
        const runtime = getFanvueRuntime() as typeof getFanvueRuntime extends () => infer T ? T & { markFinancialSync?: (input: { agentId: string; connectionId: string; deploymentId?: string; cursor?: string; startDate?: string; endDate?: string; pageNumber: number; status: "running" | "failed" | "complete"; error?: string }) => Promise<unknown> } : never;
        if (typeof runtime.markFinancialSync === "function") await runtime.markFinancialSync({ agentId, connectionId, deploymentId: input.deploymentId, cursor: result.nextCursor, startDate: input.startDate, endDate: input.endDate, pageNumber: pageNumber + 1, status: result.isDone ? "complete" : "running" });
        if (result.isDone) return { ...result, events: totalEvents, pageNumber: pageNumber + 1, recorded: { inserted, ids } };
        cursor = result.nextCursor;
      }
      throw new Error("Fanvue earnings sync exceeded the bounded 100-page restart limit");
    } catch (error) {
      const runtime = getFanvueRuntime() as typeof getFanvueRuntime extends () => infer T ? T & { markFinancialSync?: (input: { agentId: string; connectionId: string; deploymentId?: string; cursor?: string; startDate?: string; endDate?: string; pageNumber: number; status: "running" | "failed" | "complete"; error?: string }) => Promise<unknown> } : never;
      if (typeof runtime.markFinancialSync === "function") await runtime.markFinancialSync({ agentId, connectionId, deploymentId: input.deploymentId, cursor, startDate: input.startDate, endDate: input.endDate, pageNumber, status: "failed", error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  async revenueSummary(input: JsonRecord, context?: PluginContext) {
    const agentId = this.requireOwner(readAgentId(context, this.agentId));
    return await getFanvueRuntime().summarizeLedger(agentId, {
      startAt: parseLedgerBound(input, "startAt"),
      endAt: parseLedgerBound(input, "endAt"),
      currency: stringValue(input, "currency"),
      accountKind:
        input.accountKind === "app" || input.accountKind === "platform"
          ? input.accountKind
          : input.accountKind === "creator"
            ? "creator"
            : undefined,
    });
  }

  async handleCustomEndpoint(
    request: Request,
    path: string,
  ): Promise<Response | null> {
    const url = new URL(request.url, "http://fanvue.plugin");
    const normalized = path.split("?")[0].replace(/\/$/, "") || "/";
    try {
      if (request.method === "GET" && normalized === "/status") {
        return json({ connections: await this.getFanvueStatus() });
      }
      if (request.method === "POST" && normalized === "/oauth/start") {
        const body = await readJson(request);
        const clientId = stringValue(body, "clientId");
        const redirectUri =
          stringValue(body, "redirectUri") || this.settings.redirectUri;
        if (!clientId || !redirectUri)
          return json({ error: "clientId and redirectUri are required" }, 400);
        const result = await getFanvueRuntime().beginOAuth({
          agentId: this.agentId,
          clientId,
          clientSecret: stringValue(body, "clientSecret"),
          redirectUri,
          accountKind: body.accountKind === "app" ? "app" : "creator",
          scopes: Array.isArray(body.scopes)
            ? body.scopes.map(String)
            : [...FANVUE_DEFAULT_SCOPES],
        });
        return json(result, 201);
      }
      if (request.method === "GET" && normalized === "/oauth/callback") {
        const state = url.searchParams.get("state");
        const code = url.searchParams.get("code");
        if (!state || !code)
          return json({ error: "state and code are required" }, 400);
        return json(await getFanvueRuntime().completeOAuth({ state, code }));
      }
      if (request.method === "POST" && normalized === "/sync") {
        return json(await this.syncAndRecord(await readJson(request)));
      }
      if (request.method === "GET" && normalized === "/ledger/summary") {
        return json(
          await this.revenueSummary(
            Object.fromEntries(url.searchParams.entries()),
          ),
        );
      }
      if (request.method === "GET" && normalized === "/ledger/events") {
        const connection = url.searchParams.get("connectionId");
        const accountKind = url.searchParams.get("accountKind");
        const page = await getFanvueRuntime().listLedger(
          this.agentId,
          {
            numItems: Math.min(
              100,
              Math.max(1, numberValue(url.searchParams, "numItems") || 50),
            ),
            cursor: url.searchParams.get("cursor"),
          },
          {
            accountKind:
              accountKind === "creator" ||
              accountKind === "app" ||
              accountKind === "platform"
                ? accountKind
                : undefined,
            currency: url.searchParams.get("currency")?.trim() || undefined,
            startAt: parseLedgerBound(url.searchParams, "startAt"),
            endAt: parseLedgerBound(url.searchParams, "endAt"),
          },
        );
        return json({ connectionId: connection, page });
      }
      if (request.method === "POST" && normalized === "/webhook-secret") {
        const body = await readJson(request);
        const connectionId = stringValue(body, "connectionId");
        const subscriptionId = stringValue(body, "subscriptionId");
        const secret = stringValue(body, "secret");
        if (!connectionId || !subscriptionId || !secret) {
          return json(
            { error: "connectionId, subscriptionId, and secret are required" },
            400,
          );
        }
        await getFanvueRuntime().storeWebhookSecret({
          agentId: this.agentId,
          connectionId,
          subscriptionId,
          secret,
          eventTypes: Array.isArray(body.eventTypes)
            ? body.eventTypes.map(String)
            : undefined,
        });
        return json({ stored: true }, 201);
      }
      return null;
    } catch (error) {
      return json(
        { error: error instanceof Error ? error.message : String(error) },
        400,
      );
    }
  }
}
