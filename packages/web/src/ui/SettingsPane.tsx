/** @file The Settings screen: one page with a part for each thing an account can set. */

import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import { AppAddress } from "../shared/app-address.ts";
import { Routes, Views, type SettingsSection } from "../workspace/index.ts";
import { AppearanceSettings } from "./AppearanceSettings.tsx";
import { DataSettings, type DataActions } from "./DataSettings.tsx";
import { GeneralSettings } from "./GeneralSettings.tsx";
import { MailInSettings } from "./MailInSettings.tsx";
import { PeopleSettings } from "./PeopleSettings.tsx";
import { ReminderSettings } from "./ReminderSettings.tsx";
import { SecuritySettings } from "./SecuritySettings.tsx";
import { TokenSettings } from "./TokenSettings.tsx";
import { WebhookSettings } from "./WebhookSettings.tsx";

/** Settings screen settings. */
interface SettingsPaneProps {
  readonly section: SettingsSection;
  readonly state: WorkspaceState;
  /** Taking everything out, and putting it back. */
  readonly data: DataActions;
  readonly onSignOut: () => void;
}

/** What the chosen part holds. */
function Content(props: SettingsPaneProps): ReactElement {
  const { section, state } = props;
  switch (section) {
    case "general":
      return <GeneralSettings state={state} onSignOut={props.onSignOut} />;
    case "appearance":
      return <AppearanceSettings state={state} />;
    case "notifications":
      return <ReminderSettings state={state} />;
    case "security":
      return <SecuritySettings />;
    case "people":
      return <PeopleSettings />;
    case "data":
      return <DataSettings state={state} data={props.data} />;
    case "integrations":
      return (
        <>
          <MailInSettings state={state} />
          {/* Other programs cannot sign in to Home Assistant, so a token would open nothing. */}
          {AppAddress.inHomeAssistant ? null : <TokenSettings />}
          <WebhookSettings />
        </>
      );
  }
}

/** The screen. */
export function SettingsPane(props: SettingsPaneProps): ReactElement {
  const { section } = props;
  const title =
    Views.settingsSections.find(([id]) => id === section)?.[1] ?? "";
  return (
    <main className="view settings" aria-label="Settings">
      <header className="view-header">
        <h1>Settings</h1>
      </header>
      <nav className="tabs" aria-label="Settings">
        {Views.settingsSections.map(([id, name]) => (
          <a
            key={id}
            href={Routes.hashOf({ kind: "settings", section: id })}
            aria-current={id === section ? "page" : undefined}
          >
            {name}
          </a>
        ))}
      </nav>
      <section key={section} aria-label={title}>
        <h2 className="visually-hidden">{title}</h2>
        <Content {...props} />
      </section>
    </main>
  );
}
