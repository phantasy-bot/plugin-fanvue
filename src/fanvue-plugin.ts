import {
  BasePlugin,
  type PlatformCapability,
  type PluginConfig,
  type PluginTool,
} from "@phantasy/agent/plugins";
import { forwardLegacyCorePluginRoute } from "@phantasy/agent/plugin-runtime";

type FanvuePluginConfig = PluginConfig & {
  accessToken?: string;
  creatorHandle?: string;
};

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
    return forwardLegacyCorePluginRoute("fanvue", request, path);
  }

  private getConfigSnapshot(): FanvuePluginConfig {
    return (this.getConfig() || {}) as FanvuePluginConfig;
  }
}

export default FanvuePlugin;
