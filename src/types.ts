import type {
  FanvueAccountKind,
  FanvueApiRequest,
  FanvueFinancialSyncInput,
  PluginContext,
} from "@phantasy/plugin-sdk";

export type FanvueAutomationMode = "manual" | "approved" | "auto";

export type FanvuePluginConfig = {
  enabled?: boolean;
  connectionId?: string;
  accountKind?: FanvueAccountKind;
  redirectUri?: string;
  scopes?: string[];
  automation?: FanvueAutomationMode;
};

export type FanvueToolContext = Pick<PluginContext, "agentId">;

export type FanvueApiToolInput = {
  connectionId?: string;
  path?: string;
  method?: FanvueApiRequest["method"];
  query?: Record<string, string | number | boolean | undefined>;
  body?: Record<string, unknown>;
};

export type FanvueSyncToolInput = Omit<
  FanvueFinancialSyncInput,
  "connectionId" | "accountKind"
> & {
  connectionId?: string;
  accountKind?: FanvueAccountKind;
  deploymentId?: string;
  record?: boolean;
};

export type FanvueWriteGateResult = {
  status: "approval_required";
  message: string;
  automation: FanvueAutomationMode;
};

export function readAgentId(
  context: PluginContext | undefined,
  fallback: string,
): string {
  return String(context?.agentId || fallback || "default").trim() || "default";
}

export function readConfig(value: Record<string, unknown>): FanvuePluginConfig {
  const automation = value.automation;
  return {
    enabled: value.enabled !== false,
    connectionId:
      typeof value.connectionId === "string" ? value.connectionId : undefined,
    accountKind: value.accountKind === "app" ? "app" : "creator",
    redirectUri:
      typeof value.redirectUri === "string" ? value.redirectUri : undefined,
    scopes: Array.isArray(value.scopes) ? value.scopes.map(String) : undefined,
    automation:
      automation === "auto" || automation === "approved"
        ? automation
        : "manual",
  };
}
