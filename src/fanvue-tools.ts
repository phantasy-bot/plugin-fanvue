import type {
  FanvueApiRequest,
  PluginContext,
  PluginTool,
} from "@phantasy/plugin-sdk";
import type { FanvuePlugin } from "./fanvue-plugin";
import { createFanvueAudienceTools } from "./fanvue-audience-tools";
import type { FanvueSyncToolInput } from "./types";

function connectionId(
  input: Record<string, unknown>,
  plugin: FanvuePlugin,
): string {
  const value = input.connectionId;
  return typeof value === "string" && value.trim()
    ? value
    : plugin.defaultConnectionId;
}

function readString(
  input: Record<string, unknown>,
  name: string,
): string | undefined {
  return typeof input[name] === "string" && String(input[name]).trim()
    ? String(input[name]).trim()
    : undefined;
}

function readStringArray(
  input: Record<string, unknown>,
  name: string,
): string[] {
  return Array.isArray(input[name])
    ? input[name]
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean)
    : [];
}

function request(
  plugin: FanvuePlugin,
  input: Record<string, unknown>,
  method: FanvueApiRequest["method"],
  path: string,
  query?: FanvueApiRequest["query"],
  body?: FanvueApiRequest["body"],
  context?: PluginContext,
) {
  return plugin.request(
    {
      connectionId: connectionId(input, plugin),
      method,
      path,
      query,
      body,
    },
    context,
  );
}

function writeGate(plugin: FanvuePlugin, context: PluginContext | undefined) {
  return plugin.requireAutomation(context);
}

export function createFanvueTools(plugin: FanvuePlugin): PluginTool[] {
  return [
    {
      name: "fanvue_get_account",
      description: "Read the connected Fanvue account profile.",
      parameters: {
        type: "object",
        properties: { connectionId: { type: "string" } },
      },
      access: { category: "read", risk: "safe" },
      handler: async (input, context) =>
        request(
          plugin,
          input as Record<string, unknown>,
          "GET",
          "/users/me",
          undefined,
          undefined,
          context,
        ),
    },
    {
      name: "fanvue_list_chats",
      description: "List Fanvue chats for the connected creator account.",
      parameters: {
        type: "object",
        properties: {
          connectionId: { type: "string" },
          cursor: { type: "string" },
          size: { type: "number", default: 50 },
        },
      },
      access: { category: "read", risk: "safe" },
      handler: async (input, context) => {
        const values = input as Record<string, unknown>;
        return request(
          plugin,
          values,
          "GET",
          "/chats",
          {
            cursor: readString(values, "cursor"),
            size:
              typeof values.size === "number"
                ? Math.min(100, Math.max(1, values.size))
                : 50,
          },
          undefined,
          context,
        );
      },
    },
    {
      name: "fanvue_get_chat_messages",
      description: "Read a Fanvue user's chat messages.",
      parameters: {
        type: "object",
        required: ["userUuid"],
        properties: {
          connectionId: { type: "string" },
          userUuid: { type: "string" },
          cursor: { type: "string" },
          size: { type: "number", default: 50 },
        },
      },
      access: { category: "read", risk: "safe" },
      handler: async (input, context) => {
        const values = input as Record<string, unknown>;
        const userUuid = readString(values, "userUuid");
        if (!userUuid) throw new Error("userUuid is required");
        return request(
          plugin,
          values,
          "GET",
          `/chats/${encodeURIComponent(userUuid)}/messages`,
          {
            cursor: readString(values, "cursor"),
            size:
              typeof values.size === "number"
                ? Math.min(100, Math.max(1, values.size))
                : 50,
          },
          undefined,
          context,
        );
      },
    },
    {
      name: "fanvue_get_insights",
      description: "Read Fanvue earnings, subscriber, or top-spender insights.",
      parameters: {
        type: "object",
        properties: {
          connectionId: { type: "string" },
          kind: {
            type: "string",
            enum: ["earnings", "subscribers", "top-spenders"],
            default: "earnings",
          },
          startDate: { type: "string" },
          endDate: { type: "string" },
          cursor: { type: "string" },
        },
      },
      access: { category: "read", risk: "safe" },
      handler: async (input, context) => {
        const values = input as Record<string, unknown>;
        const kind = readString(values, "kind") || "earnings";
        const path =
          kind === "top-spenders"
            ? "/insights/top-spenders"
            : `/insights/${kind}`;
        return request(
          plugin,
          values,
          "GET",
          path,
          {
            startDate: readString(values, "startDate"),
            endDate: readString(values, "endDate"),
            cursor: readString(values, "cursor"),
          },
          undefined,
          context,
        );
      },
    },
    ...createFanvueAudienceTools(plugin),
    {
      name: "fanvue_sync_earnings",
      description:
        "Fetch Fanvue earnings and optionally record them in Phantasy's immutable Business ledger.",
      parameters: {
        type: "object",
        properties: {
          connectionId: { type: "string" },
          accountKind: {
            type: "string",
            enum: ["creator", "app"],
            default: "creator",
          },
          startDate: { type: "string" },
          endDate: { type: "string" },
          cursor: { type: "string" },
          size: { type: "number", default: 100 },
          record: { type: "boolean", default: true },
        },
      },
      access: { category: "read", risk: "safe" },
      handler: async (input, context) =>
        plugin.syncAndRecord(input as FanvueSyncToolInput, context),
    },
    {
      name: "fanvue_revenue_summary",
      description:
        "Summarize Fanvue revenue, reversals, payouts, and costs from the Business ledger.",
      parameters: {
        type: "object",
        properties: {
          startAt: { type: "number" },
          endAt: { type: "number" },
          currency: { type: "string" },
          accountKind: { type: "string", enum: ["creator", "app", "platform"] },
        },
      },
      access: { category: "read", risk: "safe" },
      handler: async (input, context) =>
        plugin.revenueSummary(input as Record<string, unknown>, context),
    },
    {
      name: "fanvue_send_message",
      description:
        "Send a direct Fanvue message when automation policy explicitly permits it.",
      parameters: {
        type: "object",
        required: ["userUuid"],
        properties: {
          connectionId: { type: "string" },
          creatorUserUuid: { type: "string" },
          userUuid: { type: "string" },
          text: { type: "string" },
          mediaUuids: { type: "array", items: { type: "string" } },
          price: { type: "number" },
        },
      },
      access: { category: "write", risk: "dangerous" },
      handler: async (input, context) => {
        const values = input as Record<string, unknown>;
        const gate = writeGate(plugin, context);
        if (gate) return gate;
        const userUuid = readString(values, "userUuid");
        const text = readString(values, "text");
        const mediaUuids = readStringArray(values, "mediaUuids");
        if (!userUuid || (!text && !mediaUuids.length)) {
          throw new Error("userUuid and text or mediaUuids are required");
        }
        if (values.price !== undefined && !mediaUuids.length) {
          throw new Error("A price requires mediaUuids");
        }
        const creator = readString(values, "creatorUserUuid");
        const path = creator
          ? `/creators/${encodeURIComponent(creator)}/chats/${encodeURIComponent(userUuid)}/message`
          : `/chats/${encodeURIComponent(userUuid)}/message`;
        return request(
          plugin,
          values,
          "POST",
          path,
          undefined,
          {
            text,
            mediaUuids: mediaUuids.length ? mediaUuids : undefined,
            price: typeof values.price === "number" ? values.price : undefined,
          },
          context,
        );
      },
    },
    {
      name: "fanvue_create_post",
      description:
        "Publish a Fanvue post when automation policy explicitly permits it.",
      parameters: {
        type: "object",
        required: ["text"],
        properties: {
          connectionId: { type: "string" },
          text: { type: "string" },
          mediaUuids: { type: "array", items: { type: "string" } },
          price: { type: "number" },
          scheduledAt: { type: "string" },
        },
      },
      access: { category: "write", risk: "dangerous" },
      handler: async (input, context) => {
        const values = input as Record<string, unknown>;
        const gate = writeGate(plugin, context);
        if (gate) return gate;
        const text = readString(values, "text");
        if (!text) throw new Error("text is required");
        return request(
          plugin,
          values,
          "POST",
          "/posts",
          undefined,
          {
            text,
            mediaUuids: Array.isArray(values.mediaUuids)
              ? values.mediaUuids.map(String)
              : undefined,
            price: typeof values.price === "number" ? values.price : undefined,
            scheduledAt: readString(values, "scheduledAt"),
          },
          context,
        );
      },
    },
  ];
}
