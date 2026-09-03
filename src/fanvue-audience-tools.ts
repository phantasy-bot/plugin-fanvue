import type {
  FanvueApiRequest,
  PluginContext,
  PluginTool,
} from "@phantasy/plugin-sdk";
import type { FanvuePlugin } from "./fanvue-plugin";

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

function readListSelection(
  input: Record<string, unknown>,
  name: string,
): { smartListUuids?: string[]; customListUuids?: string[] } | undefined {
  const value = input[name];
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const record = value as Record<string, unknown>;
  const smartListUuids = readStringArray(record, "smartListUuids");
  const customListUuids = readStringArray(record, "customListUuids");
  if (!smartListUuids.length && !customListUuids.length) return undefined;
  return {
    ...(smartListUuids.length ? { smartListUuids } : {}),
    ...(customListUuids.length ? { customListUuids } : {}),
  };
}

function hasListSelection(
  selection:
    | { smartListUuids?: string[]; customListUuids?: string[] }
    | undefined,
): boolean {
  return Boolean(
    selection?.smartListUuids?.length || selection?.customListUuids?.length,
  );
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

export function createFanvueAudienceTools(plugin: FanvuePlugin): PluginTool[] {
  return [
    {
      name: "fanvue_list_smart_lists",
      description:
        "Discover Fanvue smart audience lists before targeting a campaign.",
      parameters: {
        type: "object",
        properties: {
          connectionId: { type: "string" },
          creatorUserUuid: { type: "string" },
        },
      },
      access: { category: "read", risk: "safe" },
      handler: async (input, context) => {
        const values = input as Record<string, unknown>;
        const creator = readString(values, "creatorUserUuid");
        const path = creator
          ? `/creators/${encodeURIComponent(creator)}/chats/lists/smart`
          : "/chats/lists/smart";
        return request(
          plugin,
          values,
          "GET",
          path,
          undefined,
          undefined,
          context,
        );
      },
    },
    {
      name: "fanvue_list_custom_lists",
      description:
        "List Fanvue custom audience lists with pagination and search.",
      parameters: {
        type: "object",
        properties: {
          connectionId: { type: "string" },
          creatorUserUuid: { type: "string" },
          page: { type: "number", default: 1 },
          size: { type: "number", default: 20 },
          search: { type: "string" },
        },
      },
      access: { category: "read", risk: "safe" },
      handler: async (input, context) => {
        const values = input as Record<string, unknown>;
        const creator = readString(values, "creatorUserUuid");
        const path = creator
          ? `/creators/${encodeURIComponent(creator)}/chats/lists/custom`
          : "/chats/lists/custom";
        return request(
          plugin,
          values,
          "GET",
          path,
          {
            page:
              typeof values.page === "number"
                ? Math.max(1, Math.floor(values.page))
                : 1,
            size:
              typeof values.size === "number"
                ? Math.min(50, Math.max(1, Math.floor(values.size)))
                : 20,
            search: readString(values, "search"),
          },
          undefined,
          context,
        );
      },
    },
    {
      name: "fanvue_preview_list_members",
      description: "Preview members of a smart or custom list before sending.",
      parameters: {
        type: "object",
        required: ["listType", "listUuid"],
        properties: {
          connectionId: { type: "string" },
          creatorUserUuid: { type: "string" },
          listType: { type: "string", enum: ["smart", "custom"] },
          listUuid: { type: "string" },
          page: { type: "number", default: 1 },
          size: { type: "number", default: 20 },
        },
      },
      access: { category: "read", risk: "safe" },
      handler: async (input, context) => {
        const values = input as Record<string, unknown>;
        const listType = readString(values, "listType");
        const listUuid = readString(values, "listUuid");
        if (!listType || !listUuid)
          throw new Error("listType and listUuid are required");
        if (listType !== "smart" && listType !== "custom") {
          throw new Error("listType must be smart or custom");
        }
        const creator = readString(values, "creatorUserUuid");
        const prefix = creator
          ? `/creators/${encodeURIComponent(creator)}/chats`
          : "/chats";
        return request(
          plugin,
          values,
          "GET",
          `${prefix}/lists/${listType}/${encodeURIComponent(listUuid)}`,
          {
            page:
              typeof values.page === "number"
                ? Math.max(1, Math.floor(values.page))
                : 1,
            size:
              typeof values.size === "number"
                ? Math.min(50, Math.max(1, Math.floor(values.size)))
                : 20,
          },
          undefined,
          context,
        );
      },
    },
    {
      name: "fanvue_send_mass_message",
      description:
        "Send a Fanvue mass message to selected lists when automation policy explicitly permits it.",
      parameters: {
        type: "object",
        required: ["includedLists"],
        properties: {
          connectionId: { type: "string" },
          creatorUserUuid: { type: "string" },
          text: { type: "string" },
          mediaUuids: { type: "array", items: { type: "string" } },
          price: { type: "number" },
          includedLists: {
            type: "object",
            properties: {
              smartListUuids: { type: "array", items: { type: "string" } },
              customListUuids: { type: "array", items: { type: "string" } },
            },
          },
          excludedLists: {
            type: "object",
            properties: {
              smartListUuids: { type: "array", items: { type: "string" } },
              customListUuids: { type: "array", items: { type: "string" } },
            },
          },
          scheduledAt: { type: "string" },
        },
      },
      access: { category: "automation", risk: "dangerous" },
      handler: async (input, context) => {
        const values = input as Record<string, unknown>;
        const gate = writeGate(plugin, context);
        if (gate) return gate;
        const text = readString(values, "text");
        const mediaUuids = readStringArray(values, "mediaUuids");
        const includedLists = readListSelection(values, "includedLists");
        const excludedLists = readListSelection(values, "excludedLists");
        if (!text && !mediaUuids.length) {
          throw new Error("text or mediaUuids is required");
        }
        if (!hasListSelection(includedLists)) {
          throw new Error(
            "includedLists must contain at least one audience list",
          );
        }
        if (values.price !== undefined && !mediaUuids.length) {
          throw new Error("A price requires mediaUuids");
        }
        if (typeof values.price === "number" && values.price < 200) {
          throw new Error(
            "Fanvue pay-to-view prices must be at least 200 cents",
          );
        }
        const creator = readString(values, "creatorUserUuid");
        const path = creator
          ? `/creators/${encodeURIComponent(creator)}/chats/mass-messages`
          : "/chats/mass-messages";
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
            includedLists,
            excludedLists,
            scheduledAt: readString(values, "scheduledAt"),
          },
          context,
        );
      },
    },
  ];
}
