/** @file The API Tokens section of the Integrations screen. */

import {
  useState,
  type ReactElement,
  type ReactNode,
  type SubmitEvent,
} from "react";

import { AppAddress } from "../shared/app-address.ts";
import type { ApiToken, NewToken, TokenScope } from "../sync/index.ts";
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

/** What a token can be allowed to do, and what each is called. */
const SCOPES: readonly (readonly [scope: TokenScope, name: string])[] = [
  ["tasks:read", "Read tasks, comments, and files"],
  ["tasks:write", "Add and change tasks, comments, and files"],
  ["projects:read", "Read projects, sections, and labels"],
  ["projects:write", "Add and change projects, sections, and labels"],
  ["delete", "Move things to the trash"],
];

/** What the list says of each token. */
const COLUMNS = [
  "Name",
  "Scopes",
  "Created",
  "Last Used",
  "Expires",
  "Actions",
] as const;

/** The form that makes a token. */
function NewTokenForm(props: {
  readonly onCreate: (
    name: string,
    scopes: readonly TokenScope[],
    days: number | null,
  ) => Promise<boolean>;
  /** Whether another token is being changed. */
  readonly isWaiting: boolean;
}): ReactElement {
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<readonly TokenScope[]>([
    "tasks:read",
    "projects:read",
  ]);
  const [length, setLength] = useState("90 Days");
  const [busy, setBusy] = useState(false);
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    setBusy(true);
    const days = LENGTHS.find(([label]) => label === length)?.[1] ?? null;
    void props.onCreate(name, scopes, days).then((made) => {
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
          placeholder="Optional"
          onChange={(event) => {
            setName(event.currentTarget.value);
          }}
        />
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
      <fieldset className="topics scopes">
        <legend>Scopes</legend>
        <div>
          {SCOPES.map(([scope, label]) => (
            <label key={scope}>
              <input
                type="checkbox"
                checked={scopes.includes(scope)}
                onChange={(event) => {
                  const { checked } = event.currentTarget;
                  setScopes((chosen) =>
                    checked
                      ? [...chosen, scope]
                      : chosen.filter((one) => one !== scope),
                  );
                }}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <button
        type="submit"
        className="primary"
        disabled={busy || props.isWaiting || scopes.length === 0}
      >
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
          hint={
            fingerprint === null || !api.startsWith("https:")
              ? "It asks for the token, and tries it."
              : `It asks for the token, and whether to trust this server's certificate. Accept it if it shows ${fingerprint}`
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

/** When a token ends, or that it has. */
function Ending(props: { readonly expiresAt: string | null }): ReactElement {
  const dates = useDates();
  if (props.expiresAt === null) {
    return <>Never</>;
  }
  const end = new Date(props.expiresAt);
  return end <= new Date() ? (
    <span className="ended">Expired {dates.day(end)}</span>
  ) : (
    <>{dates.day(end)}</>
  );
}

/** What a token may do, in the names that programs and the API use. */
function ScopeList(props: {
  readonly scopes: readonly string[];
}): ReactElement {
  return (
    <span className="scope-list">
      {props.scopes.map((scope) => (
        <code
          key={scope}
          title={SCOPES.find(([known]) => known === scope)?.[1]}
        >
          {scope}
        </code>
      ))}
    </span>
  );
}

/** Every token, with what can be done to it. */
function TokenTable(props: {
  readonly tokens: readonly ApiToken[];
  /** Whether one of them, or a new one, is being changed. */
  readonly isWaiting: boolean;
  readonly onRotate: (token: ApiToken) => void;
  readonly onRevoke: (token: ApiToken) => void;
}): ReactElement {
  const dates = useDates();
  return (
    <table className="fact-table" aria-label="Tokens">
      <thead>
        <tr>
          {COLUMNS.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {props.tokens.map((token) => {
          const { id, name, scopes, createdAt, lastUsedAt, expiresAt } = token;
          const facts: readonly ReactNode[] = [
            <ScopeList key="scopes" scopes={scopes} />,
            dates.day(new Date(createdAt)),
            lastUsedAt === null ? "Never" : dates.day(new Date(lastUsedAt)),
            <Ending key="end" expiresAt={expiresAt} />,
          ];
          return (
            <tr key={id}>
              <th scope="row">{name}</th>
              {facts.map((fact, index) => (
                // On a phone there are no columns, so each fact says what it is.
                <td key={COLUMNS[index + 1]} data-name={COLUMNS[index + 1]}>
                  {fact}
                </td>
              ))}
              <td>
                <div className="template-actions">
                  <EndButton
                    verb="Rotate"
                    name={name}
                    effect="Its secret stops working at once. Whatever uses it needs the new one, which is shown once."
                    icon="rotate"
                    disabled={props.isWaiting}
                    onEnd={() => {
                      props.onRotate(token);
                    }}
                  />
                  <EndButton
                    verb="Revoke"
                    name={name}
                    effect="Whatever uses it can no longer reach your account."
                    icon="trash"
                    disabled={props.isWaiting}
                    onEnd={() => {
                      props.onRevoke(token);
                    }}
                  />
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Make, list, rotate, and revoke tokens. */
export function TokenSettings(): ReactElement {
  const { tokens, notify } = useController();
  const { items, error, run: runAny } = useServerList(tokens.list);
  const [isWaiting, setWaiting] = useState(false);
  // One at a time: a secret is shown once, and another must not take its place unseen.
  const run = async (work: () => Promise<void>): Promise<boolean> => {
    setWaiting(true);
    try {
      return await runAny(work);
    } finally {
      setWaiting(false);
    }
  };
  const { confirmed, form } = useConfirmation();
  const [made, setMade] = useState<NewToken | null>(null);
  const create = async (
    name: string,
    scopes: readonly TokenScope[],
    days: number | null,
  ): Promise<boolean> =>
    run(async () => {
      setMade(await confirmed(async () => tokens.create(name, scopes, days)));
    });
  const rotate = async ({ id, name }: ApiToken): Promise<void> => {
    const worked = await run(async () => {
      setMade(await confirmed(async () => tokens.rotate(id)));
    });
    if (worked) {
      notify(`${name} has a new secret, and the earlier one is off`);
    }
  };
  const revoke = async ({ id, name }: ApiToken): Promise<void> => {
    const worked = await run(async () => tokens.revoke(id));
    if (worked) {
      // The secret of another one is shown only now, so it stays.
      setMade((current) => (current?.id === id ? null : current));
      notify(`Revoked ${name}`);
    }
  };
  const list =
    items === null || items.length === 0 ? null : (
      <TokenTable
        tokens={items}
        isWaiting={isWaiting}
        onRotate={(token) => {
          void rotate(token);
        }}
        onRevoke={(token) => {
          void revoke(token);
        }}
      />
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
      <NewTokenForm onCreate={create} isWaiting={isWaiting} />
      {form}
      {made === null ? null : <MadeToken made={made} />}
      {items?.length === 0 ? <p className="hint">No tokens yet.</p> : null}
    </IntegrationSection>
  );
}
