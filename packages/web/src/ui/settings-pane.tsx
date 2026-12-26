/** @file The Settings screen: one page with a part for each thing an account can set. */

import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  hashOf,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "../workspace/index.ts";
import { AppearanceSettings } from "./appearance-settings.tsx";
import { DataSettings, type DataActions } from "./data-settings.tsx";
import { GeneralSettings } from "./general-settings.tsx";
import { MailInSettings } from "./mail-in-settings.tsx";
import { PeopleSettings } from "./people-settings.tsx";
import { ReminderSettings } from "./reminder-settings.tsx";
import { SecuritySettings } from "./security-settings.tsx";
import { TokenSettings } from "./token-settings.tsx";
import { WebhookSettings } from "./webhook-settings.tsx";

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
          <TokenSettings />
          <WebhookSettings />
        </>
      );
  }
}

/** The screen. */
export function SettingsPane(props: SettingsPaneProps): ReactElement {
  const { section } = props;
  const title = SETTINGS_SECTIONS.find(([id]) => id === section)?.[1] ?? "";
  return (
    <main className="view settings" aria-label="Settings">
      <header className="view-header">
        <h1>Settings</h1>
      </header>
      <nav className="tabs" aria-label="Settings">
        {SETTINGS_SECTIONS.map(([id, name]) => (
          <a
            key={id}
            href={hashOf({ kind: "settings", section: id })}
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
