/** @file What the Share menu holds: who has a project, what each may do, adding someone, and leaving. */

import type { Member, Role } from "@waymark/core";
import { useCallback, useEffect, useState, type ReactElement } from "react";

import type { Person } from "../sync/index.ts";
import { CanceledError, useConfirmation } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { InlineInput } from "./InlineInput.tsx";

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
  const { confirmed, form } = useConfirmation();
  const load = useCallback(() => {
    people.list().then(setEveryone, () => {
      notify("Couldn't load the people on this server.");
    });
  }, [people, notify]);
  useEffect(load, [load]);
  const has = new Set([user.id, ...props.members.map((m) => m.userId)]);
  const others = everyone.filter((person) => !has.has(person.id));
  const person = others.find(({ id }) => id === chosen) ?? others[0];
  const addNew = user.owner
    ? (form ?? (
        <InlineInput
          label="Add Someone New"
          field="Name"
          placeholder="Name"
          tip="Share with someone who has not opened Waymark yet"
          onSubmit={(name) => {
            confirmed(async () => people.add(name)).then(
              (id) => {
                // Should sharing fail, they can be picked.
                load();
                props.onAdd(id, role);
              },
              (error: unknown) => {
                const problem = CanceledError.textOf(error);
                if (problem !== null) {
                  notify(problem);
                }
              },
            );
          }}
        />
      ))
    : null;
  if (person === undefined) {
    return (
      <>
        <p className="hint">
          Everyone on this server is already here.
          {user.owner ? null : " Its owner can add more people."}
        </p>
        {user.owner ? (
          <div className="share-add">
            <RoleSelect label="Role" value={role} onChange={setRole} />
            {addNew}
          </div>
        ) : null}
      </>
    );
  }
  return (
    <>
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
      {addNew}
    </>
  );
}

/** Who has it, and what the reader can do about that. */
export function Sharing(props: {
  readonly space: Shareable;
  readonly members: readonly Member[];
}): ReactElement {
  const { sharing, user, navigate } = useController();
  const { space, members } = props;
  const [error, setError] = useState<string | null>(null);
  const run = (change: Promise<void>, done?: () => void): void => {
    setError(null);
    change.then(done, (error_: unknown) => {
      setError(error_ instanceof Error ? error_.message : "Try again.");
    });
  };
  const owned =
    members.length === 0 ||
    members.some(({ userId, role }) => userId === user.id && role === "owner");
  return (
    <div className="share">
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
    </div>
  );
}
