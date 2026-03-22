import {
  BasePlugin,
  type PlatformCapability,
  type PluginConfig,
  type PluginTool,
} from "@phantasy/agent/plugins";
import { createPluginModuleLogger } from "@phantasy/agent/plugin-runtime";

type FanvuePluginConfig = PluginConfig & {
  accessToken?: string;
  creatorHandle?: string;
};

const log = createPluginModuleLogger("FanvuePlugin");

function jsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export class FanvuePlugin extends BasePlugin implements PlatformCapability {
  name = "fanvue";
  version = "0.1.0";
  description = "Fanvue creator-business integration for Phantasy.";

  protected displayName = "Fanvue";
  protected category = "creator";
  protected tags = ["fanvue", "creator", "subscriptions", "business"];
  protected permissions = ["internet"];
  protected workspace = "business" as const;
  protected extensionKind = "integration" as const;
  protected isPlatform = true;
  protected platformFeatures = {
    messaging: true,
    autonomous: false,
  } as const;
  protected adminSurface = {
    tabId: "fanvue",
    label: "Fanvue",
    section: "business",
    workspace: "business",
    kind: "generic",
    keywords: ["fanvue", "creator", "subscriptions"],
  } as const;
  protected configSchema = {
    type: "object",
    properties: {
      enabled: { type: "boolean", default: true },
      accessToken: { type: "string" },
      creatorHandle: { type: "string" },
    },
  };

  private connected = false;
  private lastActivity?: Date;

  getTools(): PluginTool[] {
    return [];
  }

  async startBot(): Promise<{ success: boolean; message?: string }> {
    const config = this.getConfigSnapshot();
    if (!config.accessToken && !process.env.FANVUE_ACCESS_TOKEN) {
      this.connected = false;
      return {
        success: false,
        message: "Set a Fanvue access token before starting the integration.",
      };
    }

    this.connected = true;
    this.lastActivity = new Date();
    return {
      success: true,
      message: `Fanvue ready${config.creatorHandle ? ` for @${config.creatorHandle}` : ""}`,
    };
  }

  async stopBot(): Promise<{ success: boolean; message?: string }> {
    this.connected = false;
    return {
      success: true,
      message: "Fanvue integration stopped",
    };
  }

  async getBotStatus(): Promise<{
    connected: boolean;
    streaming?: boolean;
    autonomousPosting?: boolean;
    lastActivity?: Date;
    error?: string;
  }> {
    const config = this.getConfigSnapshot();
    const hasToken = Boolean(config.accessToken || process.env.FANVUE_ACCESS_TOKEN);
    return {
      connected: this.connected && hasToken,
      streaming: false,
      autonomousPosting: false,
      lastActivity: this.lastActivity,
      error: hasToken ? undefined : "Fanvue access token not configured",
    };
  }

  async handleCustomEndpoint(
    request: Request,
    path: string,
  ): Promise<Response | null> {
    try {
      if (path === "/status" && request.method === "GET") {
        const botStatus = await this.getBotStatus();
        const config = this.getConfigSnapshot();
        return jsonResponse({
          enabled: this.isEnabled(),
          connected: botStatus.connected,
          streaming: botStatus.streaming || false,
          creatorHandle: config.creatorHandle || null,
          error: botStatus.error,
        });
      }

      if (path === "/start" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        await this.onInit({} as never, body.config || {});
        const result = await this.startBot();
        return jsonResponse(result, result.success ? 200 : 400);
      }

      if (path === "/stop" && request.method === "POST") {
        const result = await this.stopBot();
        return jsonResponse(result, result.success ? 200 : 400);
      }

      if (path === "/test" && request.method === "POST") {
        const { accessToken } = await request.json().catch(() => ({}));
        if (!accessToken) {
          return jsonResponse(
            { success: false, error: "Access token is required" },
            400,
          );
        }

        const response = await fetch("https://fanvue.com/api/user/me", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });

        if (!response.ok) {
          return jsonResponse(
            { success: false, error: "Invalid access token" },
            401,
          );
        }

        const user = await response.json();
        return jsonResponse({
          success: true,
          connected: true,
          username: user.username,
          userId: user.id,
          message: `Successfully connected as @${user.username}`,
        });
      }

      if (path === "/oauth/callback" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const { code, redirectUri } = body;

        if (!code) {
          return jsonResponse(
            { success: false, error: "Authorization code is required" },
            400,
          );
        }

        const clientId = process.env.FANVUE_CLIENT_ID;
        const clientSecret = process.env.FANVUE_CLIENT_SECRET;

        if (!clientId || !clientSecret) {
          return jsonResponse(
            { success: false, error: "Fanvue OAuth not configured" },
            500,
          );
        }

        const tokenResponse = await fetch("https://fanvue.com/oauth/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            grant_type: "authorization_code",
            client_id: clientId,
            client_secret: clientSecret,
            code,
            redirect_uri:
              redirectUri ||
              "http://localhost:2000/admin/api/plugins/fanvue/oauth/callback",
          }),
        });

        if (!tokenResponse.ok) {
          const details = await tokenResponse.text();
          return jsonResponse(
            {
              success: false,
              error: "Token exchange failed",
              details,
            },
            400,
          );
        }

        return jsonResponse({
          success: true,
          tokens: await tokenResponse.json(),
        });
      }

      return null;
    } catch (error) {
      log.error("Fanvue plugin endpoint failed", {
        path,
        error: error instanceof Error ? error.message : String(error),
      });
      return jsonResponse(
        { success: false, error: "Fanvue plugin request failed" },
        500,
      );
    }
  }

  private getConfigSnapshot(): FanvuePluginConfig {
    return (this.getConfig() || {}) as FanvuePluginConfig;
  }
}

export default FanvuePlugin;
