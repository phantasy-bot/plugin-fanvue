import { BasePlugin, type PluginTool } from "@phantasy/agent/plugins";

export class FanvuePlugin extends BasePlugin {
  name = "fanvue";
  version = "2.0.0";
  description = "Fanvue creator-business integration plugin for Phantasy.";

  protected displayName = "Fanvue";
  protected category = "creator";
  protected tags = ["fanvue","creator","subscriptions","business"];
  protected permissions = ["internet"];
  protected workspace = "business" as const;
  protected extensionKind = "integration" as const;
  protected adminSurface =   {
    "tabId": "fanvue",
    "label": "Fanvue",
    "section": "business",
    "workspace": "business",
    "kind": "generic",
    "keywords": [
      "fanvue",
      "creator",
      "subscriptions",
      "business"
    ]
  } as const;
  protected configSchema =   {
    "type": "object",
    "properties": {
      "enabled": {
        "type": "boolean",
        "default": true
      }
    }
  };

  getTools(): PluginTool[] {
    return [];
  }
}

export default FanvuePlugin;
