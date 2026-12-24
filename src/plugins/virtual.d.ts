declare module "virtual:petrel-plugins" {
  export interface BundledPluginSource {
    spec: string;
    name: string;
    shortName: string;
    manifestOff: boolean;
    manifestOptions: Record<string, unknown> | null;
    error: string | null;
    pkg: {
      name: string;
      version: string;
      description: string;
      petrel: Record<string, any>;
    };
    modules: {
      main?: Record<string, any>;
      middleware?: Record<string, any>;
      gateway?: Record<string, any>;
      hooks?: Record<string, any>;
    };
  }
  export const pluginSources: BundledPluginSource[];
}
