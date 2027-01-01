/** @file The Email to Tasks section of the Integrations screen. */

import { WorkspaceStates, type WorkspaceState } from "@waymark/sync";
import {
  useCallback,
  useState,
  type ReactElement,
  type SubmitEvent,
} from "react";

import { People } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import {
  EndButton,
  IntegrationSection,
  useServerList,
} from "./IntegrationParts.tsx";

/** Where email can go. */
class MailPlaces {
  /** The projects a person can add tasks to, the Inbox first. */
  static openProjects(
    state: WorkspaceState,
  ): { readonly id: string; readonly name: string }[] {
    const inbox = WorkspaceStates.inboxOf(state);
    const others = [...state.project.values()]
      .filter(
        ({ id, isInbox, deletedAt, archivedAt }) =>
          !isInbox &&
          deletedAt === null &&
          archivedAt === null &&
          new People(state).mayEdit(id),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    return inbox === undefined ? others : [inbox, ...others];
  }
}

/** The form that makes an address. */
function NewAddress(props: {
  readonly state: WorkspaceState;
  readonly onCreate: (projectId: string) => void;
}): ReactElement {
  const projects = MailPlaces.openProjects(props.state);
  const [chosen, setChosen] = useState("");
  const projectId = chosen === "" ? (projects[0]?.id ?? "") : chosen;
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    props.onCreate(projectId);
  };
  return (
    <form className="start-form" aria-label="New Address" onSubmit={submit}>
      <label className="field">
        <span>Add Tasks To</span>
        <select
          value={projectId}
          onChange={(event) => {
            setChosen(event.currentTarget.value);
          }}
        >
          {projects.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="primary">
        Create Address
      </button>
    </form>
  );
}

/** Make, list, and remove addresses that turn email into tasks. */
export function MailInSettings(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const { state } = props;
  const { mailIn, notify } = useController();
  const [configured, setConfigured] = useState(true);
  const read = useCallback(async () => {
    const found = await mailIn.list();
    setConfigured(found.configured);
    return found.addresses;
  }, [mailIn]);
  const { items, error, run } = useServerList(read);
  const nameOf = (projectId: string | null): string => {
    const project =
      projectId === null
        ? WorkspaceStates.inboxOf(state)
        : state.project.get(projectId);
    return project?.name ?? "the Inbox, because the project was deleted";
  };
  const report = async (
    work: () => Promise<void>,
    done: string,
  ): Promise<void> => {
    if (await run(work)) {
      notify(done);
    }
  };
  const list =
    !configured || items === null || items.length === 0 ? null : (
      <ul className="templates" aria-label="Addresses">
        {items.map(({ address, projectId }) => (
          <li key={address} className="template">
            <div className="integration">
              <a className="template-name" href={`mailto:${address}`}>
                {address}
              </a>
              <p className="hint">Adds to {nameOf(projectId)}</p>
            </div>
            <div className="template-actions">
              <EndButton
                verb="Remove"
                name={address}
                effect="Email sent there is no longer added. The address cannot be had again."
                icon="trash"
                onEnd={() => {
                  void report(
                    async () => mailIn.remove(address),
                    "Address removed",
                  );
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    );
  return (
    <IntegrationSection title="Email to Tasks" error={error} list={list}>
      <p className="hint">
        {configured
          ? "Email sent to one of these addresses becomes a task. The subject becomes the title and can include dates, labels, and other details. The text becomes the description, and files are attached. Anyone who knows an address can add tasks with it."
          : "Waymark can turn email into tasks once the server's owner gives it a mailbox to read."}
      </p>
      {configured ? (
        <NewAddress
          state={state}
          onCreate={(projectId) => {
            void run(async () => mailIn.create(projectId));
          }}
        />
      ) : null}
      {configured && items !== null && items.length > 0 ? (
        <button
          type="button"
          className="quiet small"
          onClick={() => {
            void report(async () => mailIn.check(), "Checked for new email");
          }}
        >
          Check for Email Now
        </button>
      ) : null}
    </IntegrationSection>
  );
}
