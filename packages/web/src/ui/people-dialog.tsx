/** @file The People dialog: who has an account here, inviting more, and removing one. */

import { useCallback, useEffect, useState, type ReactElement } from "react";

import type { Person, SessionUser } from "../sync/index.js";
import { useFocusOnMount } from "./focus.js";
import { Backdrop } from "./overlays.js";

/** What the app can do with the people on the server. */
export interface PeopleActions {
  /** Everyone with an account. */
  readonly list: () => Promise<readonly Person[]>;
  /** Make an invite; returns its secret. */
  readonly invite: () => Promise<string>;
  /** Remove a person and everything in their account. */
  readonly remove: (id: string) => Promise<void>;
}

/** Dialog settings. */
export interface PeopleDialogProps {
  readonly user: SessionUser;
  readonly people: PeopleActions;
  readonly onClose: () => void;
}

/** One person, whom the owner can remove after a second press. */
function PersonRow(props: {
  readonly person: Person;
  readonly self: boolean;
  readonly removable: boolean;
  readonly onRemove: () => void;
}): ReactElement {
  const [asking, setAsking] = useState(false);
  const { person } = props;
  return (
    <li>
      <span>
        {person.name}
        {props.self ? <span className="hint"> (You)</span> : null}
        {person.owner ? <span className="hint"> Owner</span> : null}
      </span>
      {asking ? (
        <span className="person-confirm">
          <span className="hint">
            This deletes their account and tasks for good.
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
            onClick={props.onRemove}
          >
            Remove {person.name}
          </button>
        </span>
      ) : props.removable ? (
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
      ) : null}
    </li>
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
        Make Invite Link
      </button>
    </>
  );
}

/** The dialog. */
export function PeopleDialog(props: PeopleDialogProps): ReactElement {
  const { user, people, onClose } = props;
  const [list, setList] = useState<readonly Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const close = useFocusOnMount<HTMLButtonElement>();
  const fail = useCallback((problem: unknown) => {
    setError(problem instanceof Error ? problem.message : "Try again.");
  }, []);
  const load = useCallback(() => {
    people.list().then(setList, fail);
  }, [people, fail]);
  useEffect(load, [load]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);
  return (
    <Backdrop onClose={onClose}>
      <div
        className="dialog people"
        role="dialog"
        aria-modal="true"
        aria-label="People"
      >
        <h2>People</h2>
        <ul>
          {list.map((person) => (
            <PersonRow
              key={person.id}
              person={person}
              self={person.id === user.id}
              removable={user.owner && !person.owner}
              onRemove={() => {
                people.remove(person.id).then(load, fail);
              }}
            />
          ))}
        </ul>
        {user.owner ? (
          <Invite invite={people.invite} onError={fail} />
        ) : (
          <p className="hint">The owner can invite more people.</p>
        )}
        {error === null ? null : (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button
            ref={close}
            type="button"
            className="primary"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </Backdrop>
  );
}
