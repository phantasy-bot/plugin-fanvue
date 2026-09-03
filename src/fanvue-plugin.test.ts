import { beforeEach, describe, expect, it, vi } from "vitest";

const runtime = {
  getFanvueStatus: vi.fn(async () => []),
  request: vi.fn(async (request: unknown) => ({ status: 200, data: request })),
  syncFinancials: vi.fn(async () => ({
    events: [] as Array<{ dedupeKey: string; amountMinor: number }>,
    isDone: true,
  })),
  recordLedger: vi.fn(async () => ({ inserted: 1, ids: ["ledger-1"] })),
  summarizeLedger: vi.fn(async () => ({ revenueMinor: 0, eventCount: 0 })),
  beginOAuth: vi.fn(async () => ({
    connectionId: "connection-1",
    authorizationUrl: "https://auth.example",
  })),
  completeOAuth: vi.fn(async () => ({
    connectionId: "connection-1",
    status: "connected",
  })),
  listLedger: vi.fn(async () => ({
    page: [],
    isDone: true,
    continueCursor: "",
  })),
  storeWebhookSecret: vi.fn(async () => undefined),
};

vi.mock("@phantasy/agent/plugin-runtime", () => ({
  FANVUE_DEFAULT_SCOPES: ["openid", "offline_access", "offline"],
  getFanvueRuntime: () => runtime,
}));

import { FanvuePlugin } from "./fanvue-plugin";

describe("FanvuePlugin", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
  });

  it("declares a Business integration with safe default automation", async () => {
    const plugin = new FanvuePlugin();
    await plugin.onInit({ id: "agent-1" } as never, {
      connectionId: "connection-1",
    });
    const manifest = plugin.getManifest();

    expect(manifest.workspace).toBe("business");
    expect(manifest.extensionKind).toBe("integration");
    expect(manifest.capabilities).toContain("business.ledger");
    expect(
      plugin.getTools().some((tool) => tool.name === "fanvue_sync_earnings"),
    ).toBe(true);
  });

  it("requires explicit automation policy before writes", async () => {
    const plugin = new FanvuePlugin();
    await plugin.onInit({ id: "agent-1" } as never, {
      connectionId: "connection-1",
    });
    const send = plugin
      .getTools()
      .find((tool) => tool.name === "fanvue_send_message");
    const blocked = await send?.handler({ userUuid: "fan-1", text: "hello" }, {
      agentId: "agent-1",
    } as never);

    expect(blocked).toMatchObject({ status: "approval_required" });
    expect(runtime.request).not.toHaveBeenCalled();
  });

  it("routes approved writes through the host runtime and records sync results", async () => {
    const plugin = new FanvuePlugin();
    await plugin.onInit({ id: "agent-1" } as never, {
      connectionId: "connection-1",
      automation: "auto",
    });
    const send = plugin
      .getTools()
      .find((tool) => tool.name === "fanvue_send_message");
    await send?.handler({ userUuid: "fan-1", text: "hello" }, {
      agentId: "agent-1",
    } as never);

    const mass = plugin
      .getTools()
      .find((tool) => tool.name === "fanvue_send_mass_message");
    await mass?.handler(
      {
        text: "new drop",
        mediaUuids: ["media-1"],
        price: 200,
        includedLists: { smartListUuids: ["subscribers"] },
      },
      { agentId: "agent-1" } as never,
    );

    runtime.syncFinancials.mockResolvedValueOnce({
      events: [{ dedupeKey: "earning-1", amountMinor: 1200 }],
      isDone: true,
    });
    const sync = plugin
      .getTools()
      .find((tool) => tool.name === "fanvue_sync_earnings");
    await sync?.handler(
      { connectionId: "connection-1", accountKind: "creator" },
      { agentId: "agent-1" } as never,
    );

    expect(runtime.request).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/chats/fan-1/message", method: "POST" }),
      "agent-1",
    );
    expect(runtime.request).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/chats/mass-messages",
        method: "POST",
        body: expect.objectContaining({
          includedLists: { smartListUuids: ["subscribers"] },
        }),
      }),
      "agent-1",
    );
    expect(runtime.recordLedger).toHaveBeenCalledWith("agent-1", [
      expect.objectContaining({ dedupeKey: "earning-1" }),
    ]);
  });

  it("passes undefined when ledger bounds are absent", async () => {
    const plugin = new FanvuePlugin();
    await plugin.onInit({ id: "agent-1" } as never);

    await plugin.handleCustomEndpoint(
      new Request("http://fanvue.plugin/ledger/summary"),
      "/ledger/summary",
    );
    await plugin.handleCustomEndpoint(
      new Request("http://fanvue.plugin/ledger/events"),
      "/ledger/events",
    );

    expect(runtime.summarizeLedger).toHaveBeenCalledWith("agent-1", {
      startAt: undefined,
      endAt: undefined,
      currency: undefined,
      accountKind: undefined,
    });
    expect(runtime.listLedger).toHaveBeenCalledWith(
      "agent-1",
      expect.any(Object),
      expect.objectContaining({ startAt: undefined, endAt: undefined }),
    );
  });

  it("returns 400 for malformed ledger bounds", async () => {
    const plugin = new FanvuePlugin();
    await plugin.onInit({ id: "agent-1" } as never);

    const response = await plugin.handleCustomEndpoint(
      new Request("http://fanvue.plugin/ledger/events?startAt=invalid"),
      "/ledger/events",
    );

    expect(response?.status).toBe(400);
    await expect(response?.json()).resolves.toEqual({
      error: "startAt must be a finite number",
    });
    expect(runtime.listLedger).not.toHaveBeenCalled();
  });
});
