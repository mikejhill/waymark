/** @file People settings: who has an account here, inviting more, and removing one. */

import { useCallback, useEffect, useState, type ReactElement } from "react";

import { AppAddress } from "../shared/app-address.ts";
import type { Person } from "../sync/index.ts";
import { TeamActions } from "../workspace/index.ts";
import { AddedTeam } from "./added-team.ts";
import { CanceledError, useConfirmation } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { InlineInput } from "./InlineInput.tsx";
import { EndButton, SecretField } from "./IntegrationParts.tsx";

/** One person, whom the owner can remove after a second press. */
function PersonRow(props: {
  readonly person: Person;
  readonly self: boolean;
  readonly removable: boolean;
  readonly onRemove: () => Promise<void>;
  readonly onEndTwoStep: () => Promise<void>;
  readonly onReset: () => Promise<void>;
  readonly onError: (error: unknown) => void;
}): ReactElement {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // Its own, so that the password that is asked for can only be for this person.
  const { confirmed, form } = useConfirmation();
  const { person } = props;
  return (
    <li>
      <span>
        {person.name}
        {props.self ? <span className="hint"> (You)</span> : null}
        {person.owner ? <span className="hint"> Owner</span> : null}
      </span>
      {form ??
        (asking ? (
          <span className="person-confirm">
            <span className="hint">
              This permanently deletes their account and tasks.
            </span>
            <button
              type="button"
              className="quiet small"
              onClick={() => {
                setAsking(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="small danger"
              onClick={() => {
                confirmed(props.onRemove).catch(props.onError);
              }}
            >
              Remove {person.name}
            </button>
          </span>
        ) : props.removable ? (
          <span className="person-confirm">
            {AppAddress.inHomeAssistant ? null : (
              <button
                type="button"
                className="quiet small"
                aria-label={`Create Password Link for ${person.name}`}
                disabled={busy}
                onClick={() => {
                  // Each link ends the one before, so two at once could show the wrong one.
                  setBusy(true);
                  confirmed(props.onReset)
                    .catch(props.onError)
                    .finally(() => {
                      setBusy(false);
                    });
                }}
              >
                Create Password Link
              </button>
            )}
            {person.twoStep === true ? (
              <EndButton
                verb="Turn Off"
                name={`Two-Step Sign-In for ${person.name}`}
                shown="Turn Off Two-Step Sign-In"
                onEnd={() => {
                  confirmed(props.onEndTwoStep).catch(props.onError);
                }}
              />
            ) : null}
            <button
              type="button"
              className="quiet small"
              aria-label={`Remove ${person.name}…`}
              onClick={() => {
                setAsking(true);
              }}
            >
              Remove…
            </button>
          </span>
        ) : null)}
    </li>
  );
}

/** A link that sets someone's password, shown once. */
interface ResetLink {
  readonly name: string;
  readonly token: string;
}

/** Make an invite link and show it once. */
function Invite(props: {
  readonly invite: () => Promise<string>;
  readonly onError: (error: unknown) => void;
}): ReactElement {
  const [link, setLink] = useState<string | null>(null);
  return (
    <>
      {link === null ? null : (
        <label className="field">
          <span>Invite Link</span>
          <input
            readOnly
            value={link}
            onFocus={(event) => {
              event.currentTarget.select();
            }}
          />
        </label>
      )}
      <p className="hint">
        {link === null
          ? "An invite link lets one person create an account within 7 days."
          : "Send this link to one person. It is not shown again."}
      </p>
      <button
        type="button"
        onClick={() => {
          props.invite().then((token) => {
            setLink(`${window.location.origin}/#/join/${token}`);
          }, props.onError);
        }}
      >
        Create Invite Link
      </button>
    </>
  );
}

/** Start a team and go to it. */
function NewTeam(): ReactElement {
  const controller = useController();
  return (
    <>
      <p className="hint">
        A team shares projects, labels, and views with everyone in it.
      </p>
      <InlineInput
        label="New Team"
        className=""
        placeholder="Team name"
        onSubmit={(name) => {
          const commands = new TeamActions(controller.context()).addTeam(name);
          if (controller.run(commands, `Added ${name}`)) {
            AddedTeam.open(controller, commands);
          }
        }}
      />
    </>
  );
}

/** Everyone with an account on this server. */
export function PeopleSettings(): ReactElement {
  const { user, people, notify } = useController();
  const { confirmed, form } = useConfirmation();
  const [list, setList] = useState<readonly Person[]>([]);
  const [reset, setReset] = useState<ResetLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fail = useCallback((problem: unknown) => {
    setError(CanceledError.textOf(problem));
  }, []);
  const load = useCallback(() => {
    people.list().then(setList, fail);
  }, [people, fail]);
  useEffect(load, [load]);
  return (
    <div className="people">
      <ul>
        {list.map((person) => (
          <PersonRow
            key={person.id}
            person={person}
            self={person.id === user.id}
            removable={user.owner && !person.owner}
            onEndTwoStep={async () => {
              await people.turnOffTwoStep(person.id);
              notify(`Two-step sign-in is off for ${person.name}`);
              load();
            }}
            onReset={async () => {
              setReset(null);
              const token = await people.makeReset(person.id);
              setReset({ name: person.name, token });
            }}
            onRemove={async () => people.remove(person.id).then(load)}
            onError={fail}
          />
        ))}
      </ul>
      {reset === null ? null : (
        <SecretField
          key={reset.token}
          label={`Password Link for ${reset.name}`}
          value={`${window.location.origin}/#/reset/${reset.token}`}
          hint={`Send this link to ${reset.name} only. Whoever opens it can set their password. It works once, within 24 hours, and is not shown again.`}
        />
      )}
      {AppAddress.inHomeAssistant ? (
        <p className="hint">
          Everyone who can sign in to Home Assistant gets an account the first
          time they open Waymark.
        </p>
      ) : user.owner ? (
        <>
          {form}
          <Invite
            invite={async () => confirmed(people.invite)}
            onError={fail}
          />
        </>
      ) : (
        <p className="hint">The owner can invite more people.</p>
      )}
      <NewTeam />
      {error === null ? null : (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
