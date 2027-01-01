/** @file The Webhooks section of the Integrations screen. */

import { useState, type ReactElement, type SubmitEvent } from "react";

import type { Webhook, WebhookAction } from "../sync/index.ts";
import type { DateText } from "../workspace/index.ts";
import { useConfirmation } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { useDates } from "./Dates.tsx";
import {
  EndButton,
  IntegrationSection,
  SecretField,
  useServerList,
} from "./IntegrationParts.tsx";

/** Says what a webhook is told, and how it is doing. */
class WebhookText {
  /** What a webhook can be told about, and what each is called. */
  static readonly topics: readonly (readonly [string, string])[] = [
    ["added", "Tasks Added"],
    ["changed", "Tasks Changed"],
    ["completed", "Tasks Completed or Reopened"],
    ["deleted", "Tasks Deleted or Restored"],
    ["comments", "Comments"],
    ["projects", "Projects and Sections"],
    ["reminders", "Reminders"],
  ];

  /** What a webhook is told about, in words. */
  static topicsOf(topics: readonly string[]): string {
    return topics.length === WebhookText.topics.length
      ? "Everything"
      : WebhookText.topics
          .filter(([topic]) => topics.includes(topic))
          .map(([, name]) => name)
          .join(", ");
  }

  /** How a webhook is doing, in words. */
  static health(
    { active, lastSentAt, lastError }: Webhook,
    dates: DateText,
  ): string {
    if (lastError !== null) {
      return active
        ? `Trying again. ${lastError}.`
        : `Turned off after days without an answer. ${lastError}.`;
    }
    return lastSentAt === null
      ? "Nothing sent yet"
      : `Last sent ${dates.day(new Date(lastSentAt))}`;
  }
}

/** The form that makes a webhook; resolves to whether it was made. */
function NewWebhook(props: {
  readonly onCreate: (
    url: string,
    topics: readonly string[],
  ) => Promise<boolean>;
}): ReactElement {
  const [url, setUrl] = useState("");
  const [topics, setTopics] = useState<readonly string[]>([
    "added",
    "completed",
  ]);
  const [busy, setBusy] = useState(false);
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    setBusy(true);
    void props
      .onCreate(url, topics)
      .then((made) => {
        if (made) {
          setUrl("");
        }
      })
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <form aria-label="New Webhook" onSubmit={submit}>
      <label className="field">
        <span>Address</span>
        <input
          type="url"
          required
          value={url}
          placeholder="https://example.com/hook"
          onChange={(event) => {
            setUrl(event.currentTarget.value);
          }}
        />
      </label>
      <fieldset className="topics">
        <legend>Send</legend>
        {WebhookText.topics.map(([topic, name]) => (
          <label key={topic}>
            <input
              type="checkbox"
              checked={topics.includes(topic)}
              onChange={(event) => {
                const { checked } = event.currentTarget;
                setTopics((chosen) =>
                  checked
                    ? [...chosen, topic]
                    : chosen.filter((item) => item !== topic),
                );
              }}
            />
            {name}
          </label>
        ))}
      </fieldset>
      <button type="submit" className="primary" disabled={busy}>
        Create Webhook
      </button>
    </form>
  );
}

/** Make, list, test, and remove webhooks. */
export function WebhookSettings(): ReactElement {
  const { webhooks, notify } = useController();
  const dates = useDates();
  const { items, error, run } = useServerList(webhooks.list);
  const { confirmed, form } = useConfirmation();
  const [secret, setSecret] = useState<string | null>(null);
  const create = async (
    url: string,
    topics: readonly string[],
  ): Promise<boolean> =>
    run(async () => {
      setSecret(await confirmed(async () => webhooks.create(url, topics)));
    });
  const act = async (
    { id, url }: Webhook,
    action: WebhookAction,
    done: string,
  ): Promise<void> => {
    if (await run(async () => webhooks.act(id, action))) {
      notify(`${done} ${url}`);
    }
  };
  const list =
    items === null || items.length === 0 ? null : (
      <ul className="templates" aria-label="Webhooks">
        {items.map((webhook) => (
          <li key={webhook.id} className="template">
            <div className="integration">
              <span className="template-name">{webhook.url}</span>
              <p className="hint">
                {WebhookText.topicsOf(webhook.topics)} ·{" "}
                {WebhookText.health(webhook, dates)}
              </p>
            </div>
            <div className="template-actions">
              {webhook.active ? null : (
                <button
                  type="button"
                  className="small"
                  onClick={() => {
                    void act(webhook, "resume", "Turned on");
                  }}
                >
                  Turn On
                </button>
              )}
              <button
                type="button"
                className="quiet small"
                aria-label={`Send Test to ${webhook.url}`}
                onClick={() => {
                  void act(webhook, "test", "Sent a test to");
                }}
              >
                Send Test
              </button>
              <EndButton
                verb="Remove"
                name={webhook.url}
                effect="It gets no more messages."
                icon="trash"
                onEnd={() => {
                  setSecret(null);
                  void act(webhook, "remove", "Removed");
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    );
  return (
    <IntegrationSection title="Webhooks" error={error} list={list}>
      <p className="hint">
        A webhook sends a message to another program whenever something changes.
      </p>
      <NewWebhook onCreate={create} />
      {form}
      {secret === null ? null : (
        <SecretField
          label="Signing Secret"
          value={secret}
          hint="Copy it now. It is not shown again. The program can use it to check that messages come from this server."
        />
      )}
      {items?.length === 0 ? <p className="hint">No webhooks yet.</p> : null}
    </IntegrationSection>
  );
}
