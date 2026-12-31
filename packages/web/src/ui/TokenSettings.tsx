/** @file The API Tokens section of the Integrations screen. */

import { useState, type ReactElement, type SubmitEvent } from "react";

import { AppAddress } from "../shared/app-address.ts";
import type { NewToken, TokenAccess } from "../sync/index.ts";
import { AgentSetup, type ApiPlace } from "../workspace/index.ts";
import { useConfirmation } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { useDates } from "./Dates.tsx";
import {
  CommandField,
  EndButton,
  IntegrationSection,
  SecretField,
  useServerList,
} from "./IntegrationParts.tsx";

/** How long a new token works, and in how many days that is over. */
const LENGTHS: readonly (readonly [label: string, days: number | null])[] = [
  ["30 Days", 30],
  ["90 Days", 90],
  ["365 Days", 365],
  ["Until Revoked", null],
];

/** The form that makes a token. */
function NewTokenForm(props: {
  readonly onCreate: (
    name: string,
    access: TokenAccess,
    days: number | null,
  ) => Promise<boolean>;
}): ReactElement {
  const [name, setName] = useState("");
  const [access, setAccess] = useState<TokenAccess>("read");
  const [length, setLength] = useState("90 Days");
  const [busy, setBusy] = useState(false);
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (name.trim() === "") {
      return;
    }
    setBusy(true);
    const days = LENGTHS.find(([label]) => label === length)?.[1] ?? null;
    void props.onCreate(name, access, days).then((made) => {
      setBusy(false);
      if (made) {
        setName("");
      }
    });
  };
  return (
    <form className="start-form" aria-label="New Token" onSubmit={submit}>
      <label className="field">
        <span>Name</span>
        <input
          value={name}
          maxLength={60}
          placeholder="What it is for"
          onChange={(event) => {
            setName(event.currentTarget.value);
          }}
        />
      </label>
      <label className="field">
        <span>Access</span>
        <select
          value={access}
          onChange={(event) => {
            setAccess(event.currentTarget.value === "write" ? "write" : "read");
          }}
        >
          <option value="read">Read Only</option>
          <option value="write">Read and Change</option>
        </select>
      </label>
      <label className="field">
        <span>Works For</span>
        <select
          value={length}
          onChange={(event) => {
            setLength(event.currentTarget.value);
          }}
        >
          {LENGTHS.map(([label]) => (
            <option key={label}>{label}</option>
          ))}
        </select>
      </label>
      <button type="submit" className="primary" disabled={busy}>
        Create Token
      </button>
    </form>
  );
}

/** The secret of a token just made, and what to run where it is to be used. */
function MadeToken(props: { readonly made: NewToken }): ReactElement {
  const { secret, fingerprint, names } = props.made;
  const place: ApiPlace = {
    origin: window.location.origin,
    inHomeAssistant: AppAddress.inHomeAssistant,
    fingerprint,
    names,
  };
  const api = AgentSetup.address(place);
  const commands = AgentSetup.commands(place);
  return (
    <>
      <SecretField
        label="New Token"
        value={secret}
        hint="Copy it now. It is not shown again, and whoever has it can use your account this way."
      />
      <section className="setup" aria-label="Set Up an Agent or a Script">
        <h3>Set Up an Agent or a Script</h3>
        <p className="hint">
          Run these in a terminal where it works, with{" "}
          <a href="https://docs.astral.sh/uv/" target="_blank" rel="noreferrer">
            uv
          </a>{" "}
          installed.
        </p>
        <CommandField
          label="Sign In"
          command={commands.signIn}
          hint="It asks for the token."
        />
        <CommandField
          label="Check"
          command={commands.check}
          hint={
            fingerprint === null || !api.startsWith("https:")
              ? "It says whether everything works."
              : `It asks once whether to trust this server's certificate. Say yes if it shows ${fingerprint}`
          }
        />
        <CommandField
          label="Install the Skill"
          command={commands.skill}
          hint="For agents only. Leave it out if something else keeps their skills up to date."
        />
      </section>
    </>
  );
}

/** Make, list, and revoke tokens. */
export function TokenSettings(): ReactElement {
  const { tokens, notify } = useController();
  const dates = useDates();
  const { items, error, run } = useServerList(tokens.list);
  const { confirmed, form } = useConfirmation();
  const [made, setMade] = useState<NewToken | null>(null);
  const create = async (
    name: string,
    access: TokenAccess,
    days: number | null,
  ): Promise<boolean> =>
    run(async () => {
      setMade(await confirmed(async () => tokens.create(name, access, days)));
    });
  /** When a token ends, or that it has. */
  const endText = (expiresAt: string | null): string => {
    if (expiresAt === null) {
      return "";
    }
    const end = new Date(expiresAt);
    return ` · ${end <= new Date() ? "Expired" : "Expires"} ${dates.day(end)}`;
  };
  const revoke = async (id: string, name: string): Promise<void> => {
    const worked = await run(async () => tokens.revoke(id));
    if (worked) {
      setMade(null);
      notify(`Revoked ${name}`);
    }
  };
  const list =
    items === null || items.length === 0 ? null : (
      <ul className="templates" aria-label="Tokens">
        {items.map(({ id, name, access, createdAt, lastUsedAt, expiresAt }) => (
          <li key={id} className="template">
            <div className="integration">
              <span className="template-name">{name}</span>
              <span className="hint">
                {access === "write" ? "Read and Change" : "Read Only"}
                {" · "}
                {lastUsedAt === null
                  ? `Made ${dates.day(new Date(createdAt))}, never used`
                  : `Last used ${dates.day(new Date(lastUsedAt))}`}
                {endText(expiresAt)}
              </span>
            </div>
            <div className="template-actions">
              <EndButton
                verb="Revoke"
                name={name}
                onEnd={() => {
                  void revoke(id, name);
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    );
  return (
    <IntegrationSection title="API Tokens" error={error} list={list}>
      <p className="hint">
        A token lets a script or another app use Waymark as you. Programs can
        read what the API offers at{" "}
        <a href={AppAddress.of("/api/v1/openapi.json")}>/api/v1/openapi.json</a>
        .
      </p>
      {AppAddress.inHomeAssistant ? (
        <p className="hint">
          A token opens Waymark only, nothing else of Home Assistant. Programs
          need a port of their own: on the app’s Configuration page in Home
          Assistant, under Network, enter 29296 and save.
        </p>
      ) : null}
      <NewTokenForm onCreate={create} />
      {form}
      {made === null ? null : <MadeToken made={made} />}
      {items?.length === 0 ? <p className="hint">No tokens yet.</p> : null}
    </IntegrationSection>
  );
}
