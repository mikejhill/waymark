/** @file What can be done with a view, for its More button and for the menu of its link: rename, move, archive, delete. */

import type { Project } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  EntityActions,
  FieldActions,
  FilterActions,
  LabelActions,
  ManagedPlaces,
  OrderActions,
  Ordering,
  People,
  PlaceActions,
  ProjectActions,
  ProjectColors,
  Routes,
  SettingActions,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { DeleteItem } from "./DeleteItem.tsx";
import { InlineInput } from "./InlineInput.tsx";
import { ListItems } from "./ListMenu.tsx";
import { MoreChoices, type MoreProps } from "./more-choices.ts";
import { ProjectMark } from "./PlaceMarks.tsx";
import { ShownView } from "./shown-view.ts";
import {
  DeleteTeam,
  OfferSelect,
  PlaceSelect,
  TeamItems,
} from "./TeamActions.tsx";

/** What every group of menu items needs. */
interface ItemsProps extends MoreProps {
  readonly close: () => void;
}

/** Where the view shows up: favorites, home, and the team it is offered to. */
function PlaceItems(props: ItemsProps): ReactElement {
  const controller = useController();
  const { state, viewRef, close } = props;
  const target = MoreChoices.favoriteTarget(props);
  return (
    <>
      {target === null ? null : (
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            controller.run(
              new EntityActions(controller.context()).toggleFavorite(
                target.kind,
                target.id,
              ),
              target.favorite ? "Removed from favorites" : "Added to favorites",
              { silent: true },
            );
            close();
          }}
        >
          {target.favorite ? "Unfavorite" : "Favorite"}
        </button>
      )}
      {MoreChoices.canBeHome(state, viewRef) ? (
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            controller.run(
              new SettingActions(controller.context()).setHomeView(
                Routes.hashOf(viewRef),
              ),
              "Set as home view",
            );
            close();
          }}
        >
          Set as home
        </button>
      ) : null}
      {target === null || target.kind === "project" ? null : (
        <OfferSelect kind={target.kind} id={target.id} state={state} />
      )}
    </>
  );
}

/** Rename or delete a filter. */
function FilterItems(
  props: ItemsProps & { readonly id: string },
): ReactElement | null {
  const controller = useController();
  const { id, state, close } = props;
  const filter = FilterActions.ownFilter({ state }, id);
  if (filter === null) {
    return null;
  }
  return (
    <div className="menu-part">
      <InlineInput
        label="Rename"
        className="menu-item"
        placeholder="Filter name"
        inUse
        initial={filter.name}
        onSubmit={(name) => {
          controller.run(
            new EntityActions(controller.context()).rename("view", id, name),
            "Renamed filter",
          );
          close();
        }}
      />
      <DeleteItem
        label="Delete filter"
        name={filter.name}
        id={id}
        commands={() =>
          new EntityActions(controller.context()).trash("view", id)
        }
        onKeep={close}
        onDelete={() => {
          if (
            controller.run(
              new EntityActions(controller.context()).trash("view", id),
              `Deleted ${filter.name}`,
            )
          ) {
            ShownView.leave(controller, props.viewRef);
          }
          close();
        }}
      />
    </div>
  );
}

/** Rename or delete a label, along with its name on the tasks that have it. */
function LabelItems(
  props: ItemsProps & { readonly name: string },
): ReactElement | null {
  const controller = useController();
  const { state, close } = props;
  const label = MoreChoices.labelOf(state, props.name, props.labelId);
  if (
    label === undefined ||
    !new People(state).mayEdit(label.teamId ?? null) ||
    // A page shows every label with its name, so it does not say which one is meant.
    (props.labelId === undefined &&
      new ManagedPlaces(state).isLabelTaken(label.name, label.id))
  ) {
    return null;
  }
  return (
    <div className="menu-part">
      <InlineInput
        label="Rename"
        className="menu-item"
        placeholder="Label name"
        inUse
        initial={label.name}
        onSubmit={(typed) => {
          const result = new PlaceActions(controller.context()).renameLabel(
            label,
            typed,
          );
          if (!result.ok) {
            controller.notify(result.error);
            return;
          }
          const name = FieldActions.labelName(typed) ?? label.name;
          const here = ShownView.isHere(props.viewRef);
          if (controller.run(result.commands, result.label) && here) {
            controller.navigate({ kind: "label", name });
          }
          close();
        }}
      />
      <DeleteItem
        label="Delete label"
        name={`@${label.name}`}
        id={label.id}
        commands={() => new LabelActions(controller.context()).delete(label)}
        onKeep={close}
        onDelete={() => {
          if (
            controller.run(
              new LabelActions(controller.context()).delete(label),
              `Deleted @${label.name}, also from its tasks`,
            )
          ) {
            ShownView.leave(controller, props.viewRef);
          }
          close();
        }}
      />
    </div>
  );
}

/** Change the project itself: its sections, name, place, and text. */
function ProjectItems(
  props: ItemsProps & { readonly project: Project },
): ReactElement {
  const controller = useController();
  const { project, state, close } = props;
  const { id, name, isInbox } = project;
  const { onEditText } = props;
  const open = project.archivedAt === null;
  return (
    <>
      {open ? (
        <InlineInput
          label="Add section"
          className="menu-item"
          placeholder="Section name"
          onSubmit={(text) => {
            controller.run(
              new ProjectActions(controller.context()).addSection(id, text),
              "Added section",
            );
            close();
          }}
        />
      ) : null}
      {isInbox ? null : (
        <InlineInput
          label="Rename"
          className="menu-item"
          placeholder="Project name"
          initial={name}
          onSubmit={(text) => {
            controller.run(
              new EntityActions(controller.context()).rename(
                "project",
                id,
                text,
              ),
              "Renamed project",
            );
            close();
          }}
        />
      )}
      {open && onEditText !== undefined ? (
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            close();
            onEditText();
          }}
        >
          Edit as text
        </button>
      ) : null}
      {new Ordering(state).holdsProjects(project) ? (
        <InlineInput
          label="Add a sub-project"
          className="menu-item"
          placeholder="Project name"
          onSubmit={(text) => {
            controller.run(
              new ProjectActions(controller.context()).add(text, id),
              `Added a project inside ${name}`,
            );
            close();
          }}
        />
      ) : null}
      {isInbox ? null : <ColorSelect project={project} state={state} />}
      {isInbox ? null : <InsideSelect project={project} state={state} />}
      {isInbox ? null : <PlaceSelect project={project} state={state} />}
    </>
  );
}

/** Choose the color of a project, which everyone it is shared with sees. */
function ColorSelect(props: {
  readonly project: Project;
  readonly state: WorkspaceState;
}): ReactElement {
  const controller = useController();
  const { project, state } = props;
  return (
    <label className="menu-field">
      <span>Color</span>
      <ProjectMark id={project.id} state={state} />
      <select
        className="place"
        title="The color of its icon, wherever its name stands"
        value={ProjectColors.chosen(project)}
        onChange={(event) => {
          controller.run(
            ProjectColors.choose(
              controller.context(),
              project,
              event.target.value,
            ),
            `Changed the color of ${project.name}`,
            { silent: true },
          );
        }}
      >
        <option value={ProjectColors.automatic}>Automatic</option>
        {[...Object.keys(ProjectColors.hues), ProjectColors.none].map(
          (color) => (
            <option key={color} value={color}>
              {`${color.charAt(0).toUpperCase()}${color.slice(1)}`}
            </option>
          ),
        )}
      </select>
    </label>
  );
}

/** Choose the project that one of the user's own is inside; absent when there is none to choose. */
function InsideSelect(props: {
  readonly project: Project;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { project, state } = props;
  const around = new Ordering(state).projectsAround(project);
  if (!Ordering.isPersonal(project) || around.length === 0) {
    return null;
  }
  return (
    <label className="menu-field">
      <span>Parent</span>
      <select
        className="place"
        title="The project this one is inside of"
        value={project.parentId ?? ""}
        onChange={(event) => {
          const parent = state.project.get(event.target.value);
          controller.run(
            new OrderActions(controller.context()).placeInside(
              project,
              parent?.id ?? null,
            ),
            parent === undefined
              ? `Moved ${project.name} to the top level`
              : `Moved ${project.name} into ${parent.name}`,
          );
        }}
      >
        <option value="">None</option>
        {around.map(({ project: other, depth }) => (
          <option key={other.id} value={other.id}>
            {`${"\u2003".repeat(depth)}${other.name}`}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Archive or delete a project. */
function EndingItems(props: {
  readonly project: Project;
  readonly close: () => void;
}): ReactElement {
  const controller = useController();
  const { project, close } = props;
  return (
    <div className="menu-part">
      <button
        type="button"
        className="menu-item"
        onClick={() => {
          const archived = project.archivedAt === null;
          controller.run(
            new ProjectActions(controller.context()).setArchived(
              project.id,
              archived,
            ),
            archived
              ? `Archived ${project.name}`
              : `Unarchived ${project.name}`,
          );
          close();
        }}
      >
        {project.archivedAt === null ? "Archive" : "Unarchive"}
      </button>
      <DeleteItem
        label="Delete project"
        name={project.name}
        id={project.id}
        commands={() =>
          new EntityActions(controller.context()).trash("project", project.id)
        }
        onKeep={close}
        onDelete={() => {
          if (
            controller.run(
              new EntityActions(controller.context()).trash(
                "project",
                project.id,
              ),
              `Deleted ${project.name}`,
            )
          ) {
            ShownView.leave(controller, { kind: "project", id: project.id });
          }
          close();
        }}
      />
    </div>
  );
}

/** A link to what happened in a project or team. */
function HistoryItem(props: { readonly id: string }): ReactElement {
  return (
    <a
      className="menu-item"
      href={Routes.hashOf({ kind: "history", of: "project", id: props.id })}
    >
      Audit trail
    </a>
  );
}

/** Everything under More for a project or the Inbox. */
function ProjectParts(
  props: ItemsProps & { readonly project: Project },
): ReactElement {
  const { project, state, close } = props;
  return (
    <>
      <div className="menu-part">
        {new People(state).mayEdit(project.id) ? (
          <ProjectItems {...props} />
        ) : null}
        {project.isInbox ? null : <HistoryItem id={project.id} />}
      </div>
      <div className="menu-part">
        <ListItems
          project={project}
          state={state}
          close={close}
          onTemplate={props.onTemplate}
        />
      </div>
      {new People(state).mayEnd(project) ? (
        <EndingItems project={project} close={close} />
      ) : null}
    </>
  );
}

/** Everything under More for a team. */
function TeamParts(
  props: ItemsProps & { readonly teamId: string },
): ReactElement {
  const { teamId, state, close } = props;
  return (
    <>
      <div className="menu-part">
        <TeamItems teamId={teamId} state={state} close={close} />
        <HistoryItem id={teamId} />
      </div>
      <DeleteTeam teamId={teamId} state={state} close={close} />
    </>
  );
}

/** Everything that can be done with a view, for its More button and for the menu of its link. */
export function MoreItems(props: ItemsProps): ReactElement {
  const { viewRef, state, project } = props;
  return (
    <>
      {MoreChoices.favoriteTarget(props) !== null ||
      MoreChoices.canBeHome(state, viewRef) ? (
        <div className="menu-part">
          <PlaceItems {...props} />
        </div>
      ) : null}
      {viewRef.kind === "saved" ? (
        <FilterItems {...props} id={viewRef.id} />
      ) : null}
      {viewRef.kind === "label" ? (
        <LabelItems {...props} name={viewRef.name} />
      ) : null}
      {project === null ? null : <ProjectParts {...props} project={project} />}
      {viewRef.kind === "team" ? (
        <TeamParts {...props} teamId={viewRef.id} />
      ) : null}
    </>
  );
}
