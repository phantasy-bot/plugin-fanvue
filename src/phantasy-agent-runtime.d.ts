declare module "@phantasy/agent/plugin-runtime" {
  import type {
    BusinessLedgerInput,
    FanvueAccountKind,
    FanvueApiRequest,
    FanvueApiResponse,
    FanvueConnectionSummary,
    FanvueFinancialSyncInput,
    FanvueFinancialSyncResult,
  } from "@phantasy/plugin-sdk";

  export const FANVUE_DEFAULT_SCOPES: readonly string[];

  export function getFanvueRuntime(): {
    getFanvueStatus(agentId?: string): Promise<FanvueConnectionSummary[]>;
    request<T = unknown>(
      request: FanvueApiRequest,
      agentId?: string,
    ): Promise<FanvueApiResponse<T>>;
    syncFinancials(
      input: FanvueFinancialSyncInput & { agentId?: string },
    ): Promise<FanvueFinancialSyncResult>;
    beginOAuth(input: {
      agentId: string;
      clientId: string;
      clientSecret?: string;
      redirectUri: string;
      accountKind?: FanvueAccountKind;
      scopes?: string[];
    }): Promise<{ connectionId: string; authorizationUrl: string }>;
    completeOAuth(input: {
      state: string;
      code: string;
    }): Promise<FanvueConnectionSummary>;
    recordLedger(
      agentId: string,
      events: BusinessLedgerInput[],
    ): Promise<{ inserted: number; ids: string[] }>;
    listLedger(
      agentId: string,
      paginationOpts: { numItems: number; cursor: string | null },
      filters?: {
        accountKind?: FanvueAccountKind | "platform";
        currency?: string;
        startAt?: number;
        endAt?: number;
      },
    ): Promise<unknown>;
    summarizeLedger(
      agentId: string,
      filters?: Record<string, unknown>,
    ): Promise<unknown>;
    storeWebhookSecret(input: {
      agentId: string;
      connectionId: string;
      subscriptionId: string;
      secret: string;
      eventTypes?: string[];
    }): Promise<void>;
  };
}
