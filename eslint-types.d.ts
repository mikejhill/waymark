/** @file Types for lint plugins that ship without their own. */

declare module "eslint-plugin-jsx-a11y" {
  import type { Linter } from "eslint";

  /** The rule sets that the configuration uses. */
  const plugin: {
    readonly flatConfigs: { readonly strict: Linter.Config };
  };
  // eslint-disable-next-line import-x/no-default-export -- the plugin has no other export
  export default plugin;
}
