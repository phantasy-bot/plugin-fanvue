import { beforeEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({
  request: vi.fn(async (request: unknown, agentId?: string) => ({
    status: 200,
    data: { request, agentId },
  })),
  syncFinancials: vi.fn(async (input: { cursor?: string }) => ({
    events: [] as Array<{ dedupeKey: string; amountMinor: number }>,
    nextCursor: input.cursor === "cursor-2" ? undefined : "cursor-2",
    isDone: input.cursor === "cursor-2",
  })),
  recordLedger: vi.fn(async () => ({ inserted: 1, ids: ["ledger-1"] })),
  summarizeLedger: vi.fn(async () => ({ revenueMinor: 0, eventCount: 0 })),
  listLedger: vi.fn(async () => ({
    page: [],
    isDone: true,
    continueCursor: "",
  })),
  getFanvueStatus: vi.fn(async () => []),
  beginOAuth: vi.fn(),
  completeOAuth: vi.fn(),
  storeWebhookSecret: vi.fn(),
}));

vi.mock("@phantasy/agent/plugin-runtime", () => ({
  FANVUE_DEFAULT_SCOPES: ["openid", "offline_access", "offline"],
  getFanvueRuntime: () => runtime,
}));

import { FanvuePlugin } from "./fanvue-plugin";

function tool(plugin: FanvuePlugin, name: string) {
  const found = plugin.getTools().find((candidate) => candidate.name === name);
  if (!found) throw new Error(`Tool not found: ${name}`);
  return found;
}

async function createPlugin(config: Record<string, unknown> = {}) {
  const plugin = new FanvuePlugin();
  await plugin.onInit({ id: "agent-1" } as never, config);
  return plugin;
}

describe("Fanvue plugin contracts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runtime.syncFinancials.mockImplementation(async (input: { cursor?: string }) => ({
      events: [],
      nextCursor: input.cursor === "cursor-2" ? undefined : "cursor-2",
      isDone: input.cursor === "cursor-2",
    }));
    runtime.listLedger.mockResolvedValue({
      page: [],
      isDone: true,
      continueCursor: "",
    });
  });

  it("gates every outbound write when automation is not enabled", async () => {
    const plugin = await createPlugin({ connectionId: "default-connection" });
    const context = { agentId: "agent-1" } as never;

    const blockedMessage = await tool(plugin, "fanvue_send_message").handler(
      { userUuid: "user-1", text: "hello" },
      context,
    );
    const blockedPost = await tool(plugin, "fanvue_create_post").handler(
      { text: "new post" },
      context,
    );
    const blockedMassMessage = await tool(
      plugin,
      "fanvue_send_mass_message",
    ).handler(
      {
        text: "new drop",
        includedLists: { smartListUuids: ["subscribers"] },
      },
      context,
    );

    expect(blockedMessage).toMatchObject({ status: "approval_required" });
    expect(blockedPost).toMatchObject({ status: "approval_required" });
    expect(blockedMassMessage).toMatchObject({ status: "approval_required" });
    expect(runtime.request).not.toHaveBeenCalled();
  });

  it("passes default and explicit connection ids through approved writes", async () => {
    const plugin = await createPlugin({
      connectionId: "default-connection",
      automation: "auto",
    });
    const context = { agentId: "agent-1" } as never;

    await tool(plugin, "fanvue_send_message").handler(
      { userUuid: "user-1", text: "hello" },
      context,
    );
    await tool(plugin, "fanvue_create_post").handler(
      { connectionId: "post-connection", text: "new post" },
      context,
    );
    await tool(plugin, "fanvue_send_mass_message").handler(
      {
        connectionId: "mass-connection",
        text: "new drop",
        mediaUuids: ["media-1"],
        price: 200,
        includedLists: { smartListUuids: ["subscribers"] },
      },
      context,
    );

    expect(runtime.request).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        connectionId: "default-connection",
        method: "POST",
        path: "/chats/user-1/message",
      }),
      "agent-1",
    );
    expect(runtime.request).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        connectionId: "post-connection",
        method: "POST",
        path: "/posts",
      }),
      "agent-1",
    );
    expect(runtime.request).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        connectionId: "mass-connection",
        method: "POST",
        path: "/chats/mass-messages",
      }),
      "agent-1",
    );
  });

  it("rejects a tool context belonging to another agent", async () => {
    const plugin = await createPlugin({
      connectionId: "default-connection",
      automation: "auto",
    });

    await expect(
      tool(plugin, "fanvue_send_message").handler(
        { userUuid: "user-1", text: "hello" },
        { agentId: "agent-2" } as never,
      ),
    ).rejects.toThrow("Fanvue agent identity mismatch");
    expect(runtime.request).not.toHaveBeenCalled();
  });

  it("replays identical approved message, post, and mass-message requests", async () => {
    const plugin = await createPlugin({
      connectionId: "replay-connection",
      automation: "auto",
    });
    const context = { agentId: "agent-1" } as never;
    const repeat = async (name: string, input: Record<string, unknown>) => {
      const write = tool(plugin, name);
      await write.handler(input, context);
      await write.handler(input, context);
    };

    await repeat("fanvue_send_message", {
      userUuid: "user-1",
      text: "hello",
    });
    await repeat("fanvue_create_post", { text: "new post" });
    await repeat("fanvue_send_mass_message", {
      text: "new drop",
      mediaUuids: ["media-1"],
      price: 200,
      includedLists: { smartListUuids: ["subscribers"] },
    });

    expect(runtime.request).toHaveBeenCalledTimes(6);
    for (const index of [0, 2, 4]) {
      expect(runtime.request.mock.calls[index]?.[0]).toEqual(
        runtime.request.mock.calls[index + 1]?.[0],
      );
      expect(runtime.request.mock.calls[index]?.[1]).toBe("agent-1");
      expect(runtime.request.mock.calls[index + 1]?.[1]).toBe("agent-1");
    }
  });

  it("validates mass-message content, audience, and pay-to-view inputs", async () => {
    const plugin = await createPlugin({ automation: "auto" });
    const mass = tool(plugin, "fanvue_send_mass_message");
    const audience = { smartListUuids: ["subscribers"] };

    await expect(mass.handler({ includedLists: audience }, {} as never)).rejects.toThrow(
      "text or mediaUuids is required",
    );
    await expect(
      mass.handler({ text: "hello", includedLists: {} }, {} as never),
    ).rejects.toThrow("includedLists must contain at least one audience list");
    await expect(
      mass.handler({
        text: "hello",
        mediaUuids: ["media-1"],
        includedLists: audience,
        price: 100,
      }, {} as never),
    ).rejects.toThrow("at least 200 cents");
    await expect(
      mass.handler({
        text: "hello",
        mediaUuids: ["media-1"],
        includedLists: audience,
        price: 200,
      }, {} as never),
    ).resolves.toBeDefined();
  });

  it("leaves absent and empty ledger bounds undefined", async () => {
    const plugin = await createPlugin();

    const eventsResponse = await plugin.handleCustomEndpoint(
      new Request("https://plugin.example/ledger/events"),
      "/ledger/events",
    );
    const summaryResponse = await plugin.handleCustomEndpoint(
      new Request(
        "https://plugin.example/ledger/summary?startAt=&endAt=   ",
      ),
      "/ledger/summary",
    );

    expect(eventsResponse?.status).toBe(200);
    expect(summaryResponse?.status).toBe(200);
    expect(runtime.listLedger).toHaveBeenCalledWith(
      "agent-1",
      { numItems: 50, cursor: null },
      {
        accountKind: undefined,
        currency: undefined,
        startAt: undefined,
        endAt: undefined,
      },
    );
    expect(runtime.summarizeLedger).toHaveBeenCalledWith("agent-1", {
      accountKind: undefined,
      currency: undefined,
      startAt: undefined,
      endAt: undefined,
    });
  });

  it("accepts one ledger bound and preserves an explicit zero", async () => {
    const plugin = await createPlugin();

    await plugin.handleCustomEndpoint(
      new Request("https://plugin.example/ledger/summary?startAt=0"),
      "/ledger/summary",
    );
    await plugin.handleCustomEndpoint(
      new Request("https://plugin.example/ledger/events?endAt=200"),
      "/ledger/events",
    );

    expect(runtime.summarizeLedger).toHaveBeenCalledWith(
      "agent-1",
      expect.objectContaining({ startAt: 0, endAt: undefined }),
    );
    expect(runtime.listLedger).toHaveBeenCalledWith(
      "agent-1",
      expect.anything(),
      expect.objectContaining({ startAt: undefined, endAt: 200 }),
    );
  });

  it("passes both ledger bounds", async () => {
    const plugin = await createPlugin();

    const response = await plugin.handleCustomEndpoint(
      new Request(
        "https://plugin.example/ledger/events?connectionId=connection-2&numItems=2&cursor=cursor-1&startAt=100&endAt=200",
      ),
      "/ledger/events",
    );
    expect(response?.status).toBe(200);
    expect(runtime.listLedger).toHaveBeenCalledWith(
      "agent-1",
      { numItems: 2, cursor: "cursor-1" },
      expect.objectContaining({ startAt: 100, endAt: 200 }),
    );
    await expect(response?.json()).resolves.toMatchObject({
      connectionId: "connection-2",
    });
  });

  it.each([
    ["/ledger/summary", "startAt"],
    ["/ledger/events", "endAt"],
  ])("returns HTTP 400 for malformed bounds on %s", async (path, key) => {
      const plugin = await createPlugin();
      const response = await plugin.handleCustomEndpoint(
        new Request(`https://plugin.example${path}?${key}=not-a-number`),
        path,
      );

      expect(response?.status).toBe(400);
      await expect(response?.json()).resolves.toEqual({
        error: `${key} must be a finite number`,
      });
    });

  it("passes currency and account filters to ledger endpoints", async () => {
    const plugin = await createPlugin();

    await plugin.handleCustomEndpoint(
      new Request(
        "https://plugin.example/ledger/summary?accountKind=app&currency=EUR",
      ),
      "/ledger/summary",
    );
    await plugin.handleCustomEndpoint(
      new Request(
        "https://plugin.example/ledger/events?accountKind=platform&currency=USD",
      ),
      "/ledger/events",
    );

    expect(runtime.summarizeLedger).toHaveBeenCalledWith(
      "agent-1",
      expect.objectContaining({ accountKind: "app", currency: "EUR" }),
    );
    expect(runtime.listLedger).toHaveBeenCalledWith(
      "agent-1",
      expect.anything(),
      expect.objectContaining({ accountKind: "platform", currency: "USD" }),
    );
  });

  it("drains a finite continuation cursor sequence", async () => {
    runtime.syncFinancials.mockImplementationOnce(async () => ({
      events: [{ dedupeKey: "earning-1", amountMinor: 1200 }],
      nextCursor: "cursor-next",
      isDone: false,
    })).mockResolvedValueOnce({
      events: [],
      nextCursor: undefined,
      isDone: true,
    });
    const plugin = await createPlugin({ automation: "auto" });

    const result = await tool(plugin, "fanvue_sync_earnings").handler(
      {
        connectionId: "connection-2",
        accountKind: "creator",
        cursor: "cursor-current",
      },
      { agentId: "agent-1" } as never,
    );

    expect(result).toMatchObject({
      nextCursor: undefined,
      isDone: true,
      recorded: { inserted: 1, ids: ["ledger-1"] },
    });
    expect(runtime.syncFinancials).toHaveBeenNthCalledWith(1, {
      connectionId: "connection-2",
      accountKind: "creator",
      cursor: "cursor-current",
      agentId: "agent-1",
    });
    expect(runtime.syncFinancials).toHaveBeenNthCalledWith(2, {
      connectionId: "connection-2",
      accountKind: "creator",
      cursor: "cursor-next",
      agentId: "agent-1",
    });
    expect(runtime.recordLedger).toHaveBeenCalledWith("agent-1", [
      { dedupeKey: "earning-1", amountMinor: 1200 },
    ]);
  });
});
