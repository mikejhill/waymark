/** @file The Integrations screen: how other programs and this account work together. */

import type { ReactElement } from "react";

import { TokenSettings } from "./token-settings.js";
import { WebhookSettings } from "./webhook-settings.js";

/** The screen. */
export function IntegrationsPane(): ReactElement {
  return (
    <main className="view" aria-label="Integrations">
      <header className="view-header">
        <h1>Integrations</h1>
      </header>
      <TokenSettings />
      <WebhookSettings />
    </main>
  );
}
