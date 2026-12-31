/** @file The part of the Integrations screen for speaking tasks and searching by meaning, with one's own API key. */

import {
  useEffect,
  useState,
  type ReactElement,
  type SubmitEvent,
} from "react";

import type {
  AssistChange,
  AssistSettings as Settings,
} from "../sync/index.ts";
import { CanceledError, useConfirmation } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { EndButton, IntegrationSection } from "./IntegrationParts.tsx";

/** The fields for another provider or model, and what each is called. */
const DETAILS = [
  ["address", "Address"],
  ["speechModel", "Model for Speech"],
  ["writingModel", "Model for Tidying Up"],
  ["meaningModel", "Model for Search"],
] as const;

/** Makes a change; resolves to whether it worked. */
type Change = (change: AssistChange, done: string) => Promise<boolean>;

/** The field for a key. */
function KeyField(props: {
  readonly label: string;
  readonly required?: boolean;
}): ReactElement {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type="password"
        name="key"
        required={props.required}
        // It is no password of this site, so none is offered or kept.
        autoComplete="off"
        data-1p-ignore
        spellCheck={false}
      />
    </label>
  );
}

/** Reads the forms. */
class Forms {
  /** What a field of a form says. */
  static text(form: HTMLFormElement, name: string): string {
    const value = new FormData(form).get(name);
    return typeof value === "string" ? value.trim() : "";
  }
}

/** Give a key for the first time. */
function NewKey(props: { readonly onChange: Change }): ReactElement {
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const key = Forms.text(event.currentTarget, "key");
    void props.onChange({ key }, "Saved the API key");
  };
  return (
    <form aria-label="API Key" onSubmit={submit}>
      <KeyField label="API Key" required />
      <button type="submit" className="primary">
        Save Key
      </button>
    </form>
  );
}

/** Another provider, model, or key. */
function Details(props: {
  readonly settings: Settings;
  readonly onChange: Change;
}): ReactElement {
  const { settings, onChange } = props;
  const { user } = useController();
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    const key = Forms.text(form, "key");
    const change = Object.fromEntries(
      DETAILS.map(([name]) => [name, Forms.text(form, name)] as const).filter(
        ([name, value]) => user.owner || name !== "address" || value !== "",
      ),
    );
    void onChange(
      { ...change, ...(key === "" ? {} : { key }) },
      "Saved the provider and models",
    ).then((isDone) => {
      if (isDone) {
        // The key goes; the other fields start from what is saved now.
        form.reset();
      }
    });
  };
  return (
    <details>
      <summary>Provider and Models</summary>
      <p className="hint">
        Any provider that works like OpenAI will do. Enter the API key again
        when you change the address. Without a model for tidying up, tasks are
        written exactly as you say them.
      </p>
      <form
        aria-label="Provider and Models"
        // What is saved is what the fields start from.
        key={JSON.stringify(settings)}
        onSubmit={submit}
      >
        {DETAILS.filter(([name]) => user.owner || name !== "address").map(
          ([name, label]) => (
            <label key={name} className="field">
              <span>{label}</span>
              <input
                name={name}
                type={name === "address" ? "url" : "text"}
                required={name !== "writingModel"}
                defaultValue={settings[name]}
                spellCheck={false}
              />
            </label>
          ),
        )}
        <KeyField label="New API Key" />
        <button type="submit">Save</button>
      </form>
    </details>
  );
}

/** Set up speaking tasks and searching by meaning. */
export function AssistSettings(): ReactElement | null {
  const { assist, notify } = useController();
  const { confirmed, form } = useConfirmation();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fail = (problem: unknown): void => {
    setError(CanceledError.textOf(problem));
  };
  useEffect(() => {
    assist.settings().then(setSettings, fail);
  }, [assist]);
  const run = async (
    work: () => Promise<void>,
    done: string,
  ): Promise<boolean> => {
    try {
      await confirmed(work);
      setSettings(await assist.settings());
      setError(null);
      notify(done);
      return true;
    } catch (error_: unknown) {
      fail(error_);
      return false;
    }
  };
  const change: Change = async (what, done) =>
    run(async () => assist.change(what), done);
  const toggle = (name: "voice" | "meaning", label: string): ReactElement => (
    <label className="toggle">
      <input
        type="checkbox"
        checked={settings?.[name] === true}
        onChange={({ target: { checked } }) => {
          // It shows at once; what the server says comes after it.
          setSettings(
            settings === null ? null : { ...settings, [name]: checked },
          );
          void change(
            { [name]: checked },
            `Turned ${checked ? "on" : "off"}: ${label}`,
          ).then((isDone) => {
            if (!isDone) {
              setSettings(settings);
            }
          });
        }}
      />
      {label}
    </label>
  );
  return (
    <IntegrationSection
      title="Speaking and Search by Meaning"
      error={error}
      list={null}
    >
      <p className="hint">
        Speak tasks instead of typing them, and find tasks by what they mean.
        This uses your own API key from OpenAI, which charges you for it. The
        key is stored encrypted on this server and never shown again.
      </p>
      {settings === null ? null : settings.keyEnd === null ? (
        <NewKey onChange={change} />
      ) : (
        <>
          <p>
            {settings.keyEnd === ""
              ? "An API key is saved."
              : `Your API key ends in ${settings.keyEnd}.`}{" "}
            <EndButton
              verb="Remove"
              name="API Key"
              onEnd={() => {
                void run(async () => assist.remove(), "Removed the API key");
              }}
            />
          </p>
          {toggle("voice", "Speak Tasks")}
          <p className="hint">
            Sends your recording and the names of your projects and labels.
          </p>
          {toggle("meaning", "Search by Meaning")}
          <p className="hint">
            Sends the text of all your open tasks, and of each search.
          </p>
          <Details settings={settings} onChange={change} />
        </>
      )}
      {form}
    </IntegrationSection>
  );
}
