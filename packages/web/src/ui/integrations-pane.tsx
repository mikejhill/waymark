/** @file The Integrations screen: how other programs and this account work together. */

import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import { MailInSettings } from "./mail-in-settings.js";
import { TokenSettings } from "./token-settings.js";
import { WebhookSettings } from "./webhook-settings.js";

/** The screen. */
export function IntegrationsPane(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  return (
    <main className="view" aria-label="Integrations">
      <header className="view-header">
        <h1>Integrations</h1>
      </header>
      <MailInSettings state={props.state} />
      <TokenSettings />
      <WebhookSettings />
    </main>
  );
}
