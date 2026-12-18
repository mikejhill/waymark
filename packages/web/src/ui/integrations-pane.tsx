/** @file The Integrations screen: how other programs reach the account. */

import {
  useCallback,
  useEffect,
  useState,
  type ReactElement,
  type SubmitEvent,
} from "react";

import type { ApiToken, TokenAccess } from "../sync/index.js";
import { useController } from "./controller.js";

/** A problem in words. */
function problemText(problem: unknown): string {
  return problem instanceof Error ? problem.message : "Try again.";
}

/** A day as the device writes it. */
function dayText(at: string): string {
  return new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** The form that makes a token. */
function NewToken(props: {
  readonly onCreate: (name: string, access: TokenAccess) => Promise<void>;
}): ReactElement {
  const [name, setName] = useState("");
  const [access, setAccess] = useState<TokenAccess>("read");
  const [busy, setBusy] = useState(false);
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (name.trim() === "") {
      return;
    }
    setBusy(true);
    void props.onCreate(name, access).finally(() => {
      setBusy(false);
      setName("");
    });
  };
  return (
    <form className="start-form" aria-label="New Token" onSubmit={submit}>
      <label className="field">
        <span>Name</span>
        <input
          value={name}
          maxLength={60}
          placeholder="What will use it"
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
      <button type="submit" className="primary" disabled={busy}>
        Make Token
      </button>
    </form>
  );
}

/** One token, with a button to stop it. */
function TokenRow(props: {
  readonly token: ApiToken;
  readonly onRevoke: () => void;
}): ReactElement {
  const { token, onRevoke } = props;
  const [asking, setAsking] = useState(false);
  return (
    <li className="template">
      <div className="integration">
        <span className="template-name">{token.name}</span>
        <span className="hint">
          {token.access === "write" ? "Read and Change" : "Read Only"}
          {" · "}
          {token.lastUsedAt === null
            ? `Made ${dayText(token.createdAt)}, never used`
            : `Last used ${dayText(token.lastUsedAt)}`}
        </span>
      </div>
      <div className="template-actions">
        {asking ? (
          <>
            <button type="button" className="danger small" onClick={onRevoke}>
              Revoke {token.name}
            </button>
            <button
              type="button"
              className="quiet small"
              onClick={() => {
                setAsking(false);
              }}
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            className="quiet small"
            aria-label={`Revoke ${token.name}`}
            onClick={() => {
              setAsking(true);
            }}
          >
            Revoke
          </button>
        )}
      </div>
    </li>
  );
}

/** Make, list, and revoke tokens. */
function Tokens(): ReactElement {
  const { tokens, notify } = useController();
  const [list, setList] = useState<readonly ApiToken[] | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      tokens.list().then(
        (found) => {
          setList(found);
          setError(null);
        },
        (problem: unknown) => {
          setError(problemText(problem));
        },
      ),
    [tokens],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const create = async (name: string, access: TokenAccess): Promise<void> => {
    try {
      setSecret(await tokens.create(name, access));
      await load();
    } catch (problem: unknown) {
      setError(problemText(problem));
    }
  };
  const revoke = async (token: ApiToken): Promise<void> => {
    try {
      await tokens.revoke(token.id);
      setSecret(null);
      notify(`Revoked ${token.name}`);
      await load();
    } catch (problem: unknown) {
      setError(problemText(problem));
    }
  };
  return (
    <section className="group" aria-label="API Tokens">
      <h2 className="group-heading">
        <span className="waypoint" aria-hidden="true" />
        <span>API Tokens</span>
      </h2>
      <div className="integration-body">
        <p className="hint">
          A token lets a script or another app use Waymark as you. Programs can
          read what the API offers at{" "}
          <a href="/api/v1/openapi.json">/api/v1/openapi.json</a>.
        </p>
        <NewToken onCreate={create} />
        {secret === null ? null : (
          <div role="status">
            <label className="field secret">
              <span>New Token</span>
              <input
                readOnly
                value={secret}
                onFocus={(event) => {
                  event.currentTarget.select();
                }}
              />
            </label>
            <p className="hint">
              Copy it now. It is not shown again, and whoever has it can use
              your account this way.
            </p>
          </div>
        )}
        {error === null ? null : (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {list?.length === 0 ? <p className="hint">No tokens yet.</p> : null}
      </div>
      {list === null || list.length === 0 ? null : (
        <ul className="templates" aria-label="Tokens">
          {list.map((token) => (
            <TokenRow
              key={token.id}
              token={token}
              onRevoke={() => {
                void revoke(token);
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** The screen. */
export function IntegrationsPane(): ReactElement {
  return (
    <main className="view" aria-label="Integrations">
      <header className="view-header">
        <h1>Integrations</h1>
      </header>
      <Tokens />
    </main>
  );
}
