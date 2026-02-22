import { BasePlugin, PluginManifest, PluginTool } from "@phantasy/core";

export class UfanvuePlugin extends BasePlugin {
  readonly name = "fanvue";
  readonly version = "1.0.0";

  getManifest(): PluginManifest {
    return {
      name: this.name,
      version: this.version,
      description: "fanvue plugin for Phantasy",
      author: "Phantasy",
      license: "BUSL-1.1",
      repository: "https://github.com/phantasy-bot/plugin-fanvue",
    };
  }

  getTools(): PluginTool[] {
    return [];
  }

  async initialize(): Promise<void> {
    console.log("[UfanvuePlugin] Initialized");
  }
}

export default UfanvuePlugin;
