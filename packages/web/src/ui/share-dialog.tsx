/** @file The Share dialog: who has a project, what each may do, adding someone, and leaving. */

import { useEffect, useState, type ReactElement } from "react";

import type { Member, Role } from "@waymark/core";
import { membersOf, type WorkspaceState } from "@waymark/sync";

import type { Person } from "../sync/index.js";
import { useController } from "./controller.js";
import { useFocusOnMount } from "./focus.js";
import { Backdrop } from "./overlays.js";

/** What is shared: a project, or a team with everything in it. */
export interface Shareable {
  readonly kind: "project" | "team";
  readonly id: string;
  readonly name: string;
}

/** Roles an owner can give, and what each allows. */
const ROLES: readonly (readonly [Role, string])[] = [
  ["editor", "Can Edit"],
  ["commenter", "Can Comment"],
  ["viewer", "Can View"],
];

/** Choose a role. */
function RoleSelect(props: {
  readonly label: string;
  readonly value: Role;
  readonly onChange: (role: Role) => void;
}): ReactElement {
  return (
    <select
      aria-label={props.label}
      value={props.value}
      onChange={(event) => {
        const chosen = ROLES.find(([role]) => role === event.target.value);
        if (chosen !== undefined) {
          props.onChange(chosen[0]);
        }
      }}
    >
      {ROLES.map(([role, name]) => (
        <option key={role} value={role}>
          {name}
        </option>
      ))}
    </select>
  );
}

/** One member, with their role to change when the reader owns what is shared. */
function MemberRow(props: {
  readonly member: Member;
  readonly manage: boolean;
  readonly onRole: (role: Role) => void;
  readonly onRemove: () => void;
}): ReactElement {
  const { member } = props;
  if (!props.manage || member.role === "owner") {
    const role = ROLES.find(([known]) => known === member.role)?.[1] ?? "Owner";
    return (
      <li>
        <span>{member.name}</span>
        <span className="hint">{role}</span>
      </li>
    );
  }
  return (
    <li>
      <span>{member.name}</span>
      <span className="share-add">
        <RoleSelect
          label={`Role of ${member.name}`}
          value={member.role}
          onChange={props.onRole}
        />
        <button
          type="button"
          className="quiet small"
          aria-label={`Remove ${member.name}`}
          onClick={props.onRemove}
        >
          Remove
        </button>
      </span>
    </li>
  );
}

/** Pick someone on the server and a role for them. */
function AddMember(props: {
  readonly members: readonly Member[];
  readonly onAdd: (userId: string, role: Role) => void;
}): ReactElement {
  const { people, user, notify } = useController();
  const [everyone, setEveryone] = useState<readonly Person[]>([]);
  const [chosen, setChosen] = useState("");
  const [role, setRole] = useState<Role>("editor");
  useEffect(() => {
    people.list().then(setEveryone, () => {
      notify("Couldn't load the people on this server.");
    });
  }, [people, notify]);
  const has = new Set([user.id, ...props.members.map((m) => m.userId)]);
  const others = everyone.filter((person) => !has.has(person.id));
  const person = others.find(({ id }) => id === chosen) ?? others[0];
  if (person === undefined) {
    return (
      <p className="hint">
        Everyone on this server is already here. To invite more people, press
        your name in the sidebar.
      </p>
    );
  }
  return (
    <div className="share-add">
      <select
        aria-label="Person"
        value={person.id}
        onChange={(event) => {
          setChosen(event.target.value);
        }}
      >
        {others.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      <RoleSelect label="Role" value={role} onChange={setRole} />
      <button
        type="button"
        onClick={() => {
          props.onAdd(person.id, role);
        }}
      >
        Add
      </button>
    </div>
  );
}

/** The dialog. */
function ShareDialog(props: {
  readonly space: Shareable;
  readonly members: readonly Member[];
  readonly onClose: () => void;
}): ReactElement {
  const { sharing, user, navigate } = useController();
  const { space, members, onClose } = props;
  const [error, setError] = useState<string | null>(null);
  const close = useFocusOnMount<HTMLButtonElement>();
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
  const run = (change: Promise<void>, done?: () => void): void => {
    setError(null);
    change.then(done, (problem: unknown) => {
      setError(problem instanceof Error ? problem.message : "Try again.");
    });
  };
  const owned =
    members.length === 0 ||
    members.some(({ userId, role }) => userId === user.id && role === "owner");
  return (
    <Backdrop onClose={onClose}>
      <div
        className="dialog share"
        role="dialog"
        aria-modal="true"
        aria-label={`Share ${space.name}`}
      >
        <h2>Share {space.name}</h2>
        <ul>
          {members.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              manage={owned}
              onRole={(role) => {
                run(sharing.setRole(space.id, member.userId, role));
              }}
              onRemove={() => {
                run(sharing.remove(space.id, member.userId));
              }}
            />
          ))}
        </ul>
        {owned ? (
          <AddMember
            members={members}
            onAdd={(userId, role) => {
              run(sharing.add(space.id, userId, role));
            }}
          />
        ) : (
          <button
            type="button"
            className="danger"
            onClick={() => {
              run(sharing.remove(space.id, user.id), () => {
                navigate({ kind: "builtin", id: "inbox" });
              });
            }}
          >
            {space.kind === "team" ? "Leave Team" : "Leave Project"}
          </button>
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

/** The button that opens the dialog, which says how many people have the project. */
export function ShareButton(props: {
  readonly space: Shareable;
  readonly state: WorkspaceState;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const members = membersOf(props.state, props.space.id);
  return (
    <>
      <button
        type="button"
        className="quiet small"
        onClick={() => {
          setOpen(true);
        }}
      >
        {members.length === 0 ? "Share" : `Shared by ${String(members.length)}`}
      </button>
      {open ? (
        <ShareDialog
          space={props.space}
          members={members}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
