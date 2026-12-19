/** @file The open export format: everything in one workspace, and how it is added to another. */

import {
  compareKeys,
  keyBetween,
  type Attachment,
  type Comment,
  type DisplaySettings,
  type Label,
  type Project,
  type Setting,
  type Task,
} from "@waymark/core";
import { z } from "zod";

import {
  commentSchema,
  displaySchema,
  folderSchema,
  isoDate,
  labelSchema,
  memberSchema,
  notificationSchema,
  projectSchema,
  sectionSchema,
  settingSchema,
  taskSchema,
  teamSchema,
  templateSchema,
  viewSchema,
} from "./schemas.js";
import { inboxOf, type Change, type WorkspaceState } from "./state.js";

/** The version of the format this code writes, and the newest it reads. */
export const ARCHIVE_VERSION = 1;

/** Everything in a workspace, as one JSON document. */
export const archiveSchema = z.object({
  format: z.literal("waymark"),
  version: z.literal(ARCHIVE_VERSION),
  exportedAt: z.iso.datetime(),
  /** Whose workspace it was. */
  user: z.object({ id: z.string().max(64), name: z.string().max(60) }),
  entities: z.object({
    team: z.array(teamSchema).default([]),
    folder: z.array(folderSchema).default([]),
    project: z.array(projectSchema).default([]),
    member: z.array(memberSchema).default([]),
    section: z.array(sectionSchema).default([]),
    label: z.array(labelSchema).default([]),
    view: z.array(viewSchema).default([]),
    template: z.array(templateSchema).default([]),
    task: z.array(taskSchema).default([]),
    display: z.array(displaySchema).default([]),
    setting: z.array(settingSchema).default([]),
    comment: z.array(commentSchema).default([]),
    notification: z.array(notificationSchema).default([]),
  }),
  /** How many tasks the user completed, by day and project. */
  completions: z
    .array(
      z.object({
        day: isoDate,
        projectId: z.string().max(64).nullable(),
        count: z.number().int().min(1).max(10_000),
      }),
    )
    .default([]),
  /** What happened, newest first, to read; importing leaves it out. */
  history: z.array(z.unknown()).default([]),
});

/** Everything in a workspace. */
export type Archive = z.output<typeof archiveSchema>;

/** Every entity in a workspace by kind, the trash included. */
export function archiveEntities(state: WorkspaceState): Archive["entities"] {
  return {
    team: [...state.team.values()],
    folder: [...state.folder.values()],
    project: [...state.project.values()],
    member: [...state.member.values()],
    section: [...state.section.values()],
    label: [...state.label.values()],
    view: [...state.view.values()],
    template: [...state.template.values()],
    task: [...state.task.values()],
    display: [...state.display.values()],
    setting: [...state.setting.values()].flatMap((setting) => {
      const known = settingSchema.safeParse(setting);
      return known.success ? [known.data] : [];
    }),
    comment: [...state.comment.values()],
    notification: [...state.notification.values()],
  };
}

/** What importing needs from its surroundings. */
export interface ImportOptions {
  readonly newId: () => string;
  /** The stored copy of each file the archive holds, by its id in the archive. */
  readonly files: ReadonlyMap<string, Attachment>;
}

/** What an import adds. */
export interface ImportPlan {
  readonly changes: readonly Change[];
  readonly completions: Archive["completions"];
}

/** The last place among some ordered things. */
function lastOrder(
  siblings: Iterable<{ readonly order: string }>,
): string | null {
  return (
    [...siblings]
      .map(({ order }) => order)
      .sort(compareKeys)
      .at(-1) ?? null
  );
}

/** Put things after those already there, in the order they had among themselves. */
function placedAfter<T extends { readonly id: string; readonly order: string }>(
  incoming: readonly T[],
  existing: Iterable<{ readonly order: string }>,
): T[] {
  let last = lastOrder(existing);
  return [...incoming]
    .sort((a, b) => compareKeys(a.order, b.order) || a.id.localeCompare(b.id))
    .map((item) => {
      last = keyBetween(last, null);
      return { ...item, order: last };
    });
}

/** True for what is in no team. */
function isPersonal(entity: {
  readonly teamId?: string | null | undefined;
}): boolean {
  return (entity.teamId ?? null) === null;
}

/**
 * Turns an archive into changes that add to a workspace. Everything gets a new id, so an
 * import never touches what is there, even in the workspace the archive came from.
 */
class Importer {
  readonly #state: WorkspaceState;
  readonly #archive: Archive;
  readonly #options: ImportOptions;
  /** The new id of everything that is kept. */
  readonly #ids = new Map<string, string>();
  readonly #inboxId: string;

  constructor(state: WorkspaceState, archive: Archive, options: ImportOptions) {
    this.#state = state;
    this.#archive = archive;
    this.#options = options;
    this.#inboxId = inboxOf(state)?.id ?? "";
    this.#assignIds();
  }

  /** Give a new id to whatever is live and belongs to something that is kept. */
  #assignIds(): void {
    const { entities } = this.#archive;
    const keep = <T extends { id: string; deletedAt: string | null }>(
      items: readonly T[],
      belongs: (item: T) => boolean = () => true,
    ): void => {
      for (const item of items) {
        if (item.deletedAt === null && belongs(item)) {
          this.#ids.set(item.id, this.#options.newId());
        }
      }
    };
    const has = (id: string | null): boolean => this.#ids.has(id ?? "");
    keep(entities.team);
    keep(entities.folder, ({ teamId }) => has(teamId));
    keep(entities.project);
    for (const { id, isInbox } of entities.project) {
      if (isInbox) {
        this.#ids.set(id, this.#inboxId);
      }
    }
    keep(entities.section, ({ projectId }) => has(projectId));
    keep(entities.label);
    for (const label of entities.label) {
      const existing = this.#existingLabel(label);
      if (existing !== undefined) {
        this.#ids.set(label.id, existing.id);
      }
    }
    keep(entities.view);
    keep(entities.template);
    keep(entities.task, ({ projectId }) => has(projectId));
    keep(entities.comment, (comment) =>
      has(comment.taskId ?? comment.projectId),
    );
  }

  /** The user's own live label with the same name, which an imported one becomes. */
  #existingLabel(label: Label): Label | undefined {
    return isPersonal(label) && label.deletedAt === null
      ? [...this.#state.label.values()].find(
          (other) =>
            isPersonal(other) &&
            other.deletedAt === null &&
            other.name.toLowerCase() === label.name.toLowerCase(),
        )
      : undefined;
  }

  /** The new id for an old one, or null when that is not kept. */
  #id(old: string | null | undefined): string | null {
    return this.#ids.get(old ?? "") ?? null;
  }

  /** The kept items with their new ids; `fix` points their other ids at the new ones. */
  #renewed<T extends { readonly id: string }>(
    items: readonly T[],
    fix: (item: T) => Partial<T> = () => ({}),
  ): T[] {
    return items.flatMap((item) => {
      const id = this.#id(item.id);
      return id === null ? [] : [{ ...item, ...fix(item), id }];
    });
  }

  /** Everything the import adds. */
  plan(): ImportPlan {
    const { entities, completions } = this.#archive;
    const inTeam = (item: {
      readonly teamId?: string | null | undefined;
    }): { teamId: string | null } => ({ teamId: this.#id(item.teamId) });
    const state = this.#state;
    const own = <T extends { teamId?: string | null | undefined }>(
      map: ReadonlyMap<string, T>,
    ): T[] => [...map.values()].filter(isPersonal);
    const after = <
      T extends {
        readonly id: string;
        readonly order: string;
        readonly teamId?: string | null | undefined;
      },
    >(
      items: readonly T[],
      existing: Iterable<{ readonly order: string }>,
    ): T[] => [
      ...items.filter((item) => !isPersonal(item)),
      ...placedAfter(items.filter(isPersonal), existing),
    ];
    const labels = this.#renewed(entities.label, inTeam).filter(
      ({ id }) => !state.label.has(id),
    );
    return {
      changes: [
        ...this.#changes(
          "team",
          placedAfter(this.#renewed(entities.team), state.team.values()),
        ),
        ...this.#changes(
          "folder",
          this.#renewed(entities.folder, (folder) => ({
            teamId: this.#id(folder.teamId) ?? "",
          })),
        ),
        ...this.#changes("project", this.#projects()),
        ...this.#changes("section", this.#sections()),
        ...this.#changes("label", after(labels, own(state.label))),
        ...this.#changes(
          "view",
          after(this.#renewed(entities.view, inTeam), own(state.view)),
        ),
        ...this.#changes(
          "template",
          after(this.#renewed(entities.template, inTeam), own(state.template)),
        ),
        ...this.#changes("task", this.#tasks()),
        ...this.#changes("display", this.#displays()),
        ...this.#changes("setting", this.#settings()),
        ...this.#changes("comment", this.#comments()),
      ],
      completions: completions.map((tally) => ({
        ...tally,
        projectId: this.#id(tally.projectId),
      })),
    };
  }

  /** Entities of one kind as changes. */
  #changes(
    kind: Change["kind"],
    entities: readonly { readonly id: string }[],
  ): Change[] {
    // Each caller pairs a kind with entities of that kind, which the union cannot express.
    return entities.map(
      (entity) => ({ kind, id: entity.id, entity }) as Change,
    );
  }

  /** Projects, with those at the top level after the user's own. */
  #projects(): Project[] {
    const projects = this.#renewed(
      this.#archive.entities.project.filter(({ isInbox }) => !isInbox),
      ({ parentId, teamId, folderId }) => ({
        parentId: this.#id(parentId),
        teamId: this.#id(teamId),
        folderId: this.#id(teamId) === null ? null : this.#id(folderId),
      }),
    );
    const atTop = (project: Project): boolean =>
      project.parentId === null && isPersonal(project);
    return [
      ...projects.filter((project) => !atTop(project)),
      ...placedAfter(
        projects.filter(atTop),
        [...this.#state.project.values()].filter(
          (project) => atTop(project) && !project.isInbox,
        ),
      ),
    ];
  }

  /** Sections, with the Inbox's after those it has. */
  #sections(): Archive["entities"]["section"][number][] {
    const inInbox = ({ projectId }: { readonly projectId: string }): boolean =>
      projectId === this.#inboxId;
    const sections = this.#renewed(
      this.#archive.entities.section,
      ({ projectId }) => ({ projectId: this.#id(projectId) ?? "" }),
    );
    return [
      ...sections.filter((section) => !inInbox(section)),
      ...placedAfter(
        sections.filter(inInbox),
        [...this.#state.section.values()].filter(inInbox),
      ),
    ];
  }

  /** Tasks, with the Inbox's after those it has. Only the user keeps tasks given to them. */
  #tasks(): Task[] {
    const loose = (task: Task): boolean =>
      task.projectId === this.#inboxId &&
      task.parentId === null &&
      task.sectionId === null;
    const { user } = this.#archive;
    const tasks = this.#renewed(this.#archive.entities.task, (task) => ({
      projectId: this.#id(task.projectId) ?? "",
      sectionId: this.#id(task.sectionId),
      parentId: this.#id(task.parentId),
      assigneeId: task.assigneeId === user.id ? this.#state.userId : null,
    }));
    return [
      ...tasks.filter((task) => !loose(task)),
      ...placedAfter(
        tasks.filter(loose),
        [...this.#state.task.values()].filter(loose),
      ),
    ];
  }

  /** Display options for views that have none yet. */
  #displays(): DisplaySettings[] {
    return this.#archive.entities.display.flatMap((display) => {
      const [kind = "", old] = display.id.split("/");
      const target = old === undefined ? undefined : this.#id(old);
      const id = old === undefined ? kind : `${kind}/${target ?? ""}`;
      return target === null || this.#state.display.has(id)
        ? []
        : [{ ...display, id }];
    });
  }

  /** A view's address, with the id at its end replaced by the new one. */
  #hash(address: string): string {
    const start = address.lastIndexOf("/") + 1;
    const old = address.slice(start);
    return address.slice(0, start) + (this.#ids.get(old) ?? old);
  }

  /** Settings the user has not chosen yet. */
  #settings(): Setting[] {
    return this.#archive.entities.setting
      .filter(
        ({ id, value, deletedAt }) =>
          deletedAt === null &&
          !this.#state.setting.has(id) &&
          // Where email goes is chosen by hand, and the first view is one of this app.
          id !== "email" &&
          (id !== "homeView" || value.startsWith("#/")),
      )
      .map((setting) =>
        setting.id === "homeView"
          ? {
              ...setting,
              value: this.#hash(setting.value),
            }
          : setting,
      );
  }

  /** Comments with the files that came along. Other people's say who wrote them. */
  #comments(): Comment[] {
    const { user, entities } = this.#archive;
    const names = new Map(
      entities.member.map(({ userId, name }) => [userId, name]),
    );
    const mine = this.#state.userId;
    return this.#renewed(entities.comment, (comment) => {
      const { authorId } = comment;
      const others = authorId !== undefined && authorId !== user.id;
      const body = others
        ? `**${names.get(authorId) ?? "Someone else"}:** ${comment.body}`
        : comment.body;
      const attachments = comment.attachments.flatMap(
        ({ id }) => this.#options.files.get(id) ?? [],
      );
      const missing = comment.attachments.length - attachments.length;
      return {
        taskId: this.#id(comment.taskId),
        projectId: this.#id(comment.projectId),
        authorId: mine,
        reactions: [],
        attachments,
        body: (missing === 0
          ? body
          : `${body}\n\n(${String(missing)} attached ${missing === 1 ? "file was" : "files were"} not in the export.)`
        ).trim(),
      };
    });
  }
}

/** Work out what adding an archive to a workspace changes. */
export function planImport(
  state: WorkspaceState,
  archive: Archive,
  options: ImportOptions,
): ImportPlan {
  return new Importer(state, archive, options).plan();
}
