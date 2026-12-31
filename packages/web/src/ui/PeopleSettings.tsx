/** @file People settings: who has an account here, adding and inviting more, and removing one. */

import { useCallback, useEffect, useState, type ReactElement } from "react";

import { AppAddress } from "../shared/app-address.ts";
import type { Person } from "../sync/index.ts";
import { TeamActions } from "../workspace/index.ts";
import { AddedTeam } from "./added-team.ts";
import { CanceledError, useConfirmation } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { InlineInput } from "./InlineInput.tsx";
import { EndButton, SecretField } from "./IntegrationParts.tsx";

/** What someone is called, and what they are here. */
function PersonName({
  person,
  self,
}: {
  readonly person: Person;
  readonly self: boolean;
}): ReactElement {
  return (
    <span>
      {person.name}
      {self ? <span className="hint"> (You)</span> : null}
      {person.owner ? <span className="hint"> Owner</span> : null}
      {person.waiting === true ? (
        <span className="hint"> Not here yet</span>
      ) : null}
    </span>
  );
}

/** One person, whom the owner can remove after a second press. */
function PersonRow(props: {
  readonly person: Person;
  readonly self: boolean;
  readonly removable: boolean;
  readonly onRemove: () => Promise<void>;
  readonly onEndTwoStep: () => Promise<void>;
  readonly onReset: () => Promise<void>;
  /** Make the invite to the account that waits for them. */
  readonly onInvite: () => Promise<void>;
  /** Say which Home Assistant user they are. */
  readonly onTie: (homeAssistantId: string) => Promise<void>;
  readonly onError: (error: unknown) => void;
}): ReactElement {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // Its own, so that the password that is asked for can only be for this person.
  const { confirmed, form } = useConfirmation();
  const { person } = props;
  const isWaiting = person.waiting === true;
  const link = isWaiting ? "Create Invite Link" : "Create Password Link";
  return (
    <li>
      <PersonName person={person} self={props.self} />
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
            {!AppAddress.inHomeAssistant ? (
              <button
                type="button"
                className="quiet small"
                aria-label={`${link} for ${person.name}`}
                disabled={busy}
                onClick={() => {
                  // Each link ends the one before, so two at once could show the wrong one.
                  setBusy(true);
                  confirmed(isWaiting ? props.onInvite : props.onReset)
                    .catch(props.onError)
                    .finally(() => {
                      setBusy(false);
                    });
                }}
              >
                {link}
              </button>
            ) : isWaiting ? (
              <InlineInput
                label={`Set Home Assistant ID for ${person.name}`}
                face="Set Home Assistant ID"
                className="quiet small"
                field={`Home Assistant ID of ${person.name}`}
                placeholder="User ID"
                tip="Only needed when the name here is not the name in Home Assistant. The ID is there under Settings, People, Users."
                onSubmit={(id) => {
                  confirmed(async () => props.onTie(id)).catch(props.onError);
                }}
              />
            ) : null}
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

/** A link for one person, shown once. */
interface PersonalLink {
  readonly kind: "reset" | "join";
  readonly personId: string;
  readonly name: string;
  readonly token: string;
}

/** Shows a link for one person, and says what it does. */
function LinkFor({ link }: { readonly link: PersonalLink }): ReactElement {
  const { kind, name, token } = link;
  return (
    <SecretField
      label={`${kind === "reset" ? "Password" : "Invite"} Link for ${name}`}
      value={`${window.location.origin}/#/${kind}/${token}`}
      hint={
        kind === "reset"
          ? `Send this link to ${name} only. Whoever opens it can set their password. It works once, within 24 hours, and is not shown again.`
          : `Send this link to ${name} only. Whoever opens it gets their account. It works once, within 7 days, and is not shown again.`
      }
    />
  );
}

/** Add someone before they come in. */
function AddPerson(props: {
  readonly onAdd: (name: string) => void;
}): ReactElement {
  return (
    <>
      <p className="hint">
        {AppAddress.inHomeAssistant
          ? "Everyone who can sign in to Home Assistant gets an account the first time they open Waymark. To share projects with someone and give them tasks before that, add them with the name they have in Home Assistant."
          : "Add someone to share projects with them and give them tasks before they join. Their invite link opens the account that waits for them."}
      </p>
      <InlineInput
        label="Add Someone"
        className=""
        field="Name"
        placeholder="Name"
        onSubmit={props.onAdd}
      />
    </>
  );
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
          ? "Or let someone choose their own name: this invite link lets one person create an account within 7 days."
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
  const [link, setLink] = useState<PersonalLink | null>(null);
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
              setLink(null);
              const token = await people.makeReset(person.id);
              setLink({
                kind: "reset",
                personId: person.id,
                name: person.name,
                token,
              });
            }}
            onInvite={async () => {
              setLink(null);
              const token = await people.invite(person.id);
              setLink({
                kind: "join",
                personId: person.id,
                name: person.name,
                token,
              });
            }}
            onTie={async (id) => {
              await people.tie(person.id, id);
              setError(null);
              notify(`${person.name} is tied to that Home Assistant user`);
            }}
            onRemove={async () => {
              await people.remove(person.id);
              // A link of theirs no longer works.
              setLink((shown) =>
                shown?.personId === person.id ? null : shown,
              );
              load();
            }}
            onError={fail}
          />
        ))}
      </ul>
      {link === null ? null : <LinkFor key={link.token} link={link} />}
      {form}
      {user.owner ? (
        <AddPerson
          onAdd={(name) => {
            confirmed(async () => people.add(name)).then(() => {
              setError(null);
              load();
            }, fail);
          }}
        />
      ) : (
        <p className="hint">The owner can add more people.</p>
      )}
      {user.owner && !AppAddress.inHomeAssistant ? (
        <Invite
          invite={async () => confirmed(async () => people.invite())}
          onError={fail}
        />
      ) : null}
      <NewTeam />
      {error === null ? null : (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
