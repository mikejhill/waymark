/** @file The open export format: everything in one workspace, and how it is added to another. */

import {
  OrderKeys,
  type Attachment,
  type Comment,
  type DisplaySettings,
  type Label,
  type Project,
  type Setting,
  type Task,
} from "@waymark/core";
import { z } from "zod";

import { inPieces } from "./pieces.ts";
import {
  commentSchema,
  displaySchema,
  folderSchema,
  isoDate,
  labelSchema,
  MAX_COMMENT,
  memberSchema,
  notificationSchema,
  projectSchema,
  sectionSchema,
  settingSchema,
  taskSchema,
  teamSchema,
  templateSchema,
  viewSchema,
} from "./schemas.ts";
import { inboxOf, type Change, type WorkspaceState } from "./state.ts";

/** The version of the format this code writes, and the newest it reads. */
export const ARCHIVE_VERSION = 1;

/** How many completions one import counts, which is a hundred a day for 27 years. */
const MAX_COMPLETIONS = 1_000_000;

/** Entities of one kind, no two with the same id. */
function listOf<T extends z.ZodType<{ readonly id: string }>>(
  schema: T,
): z.ZodDefault<z.ZodArray<T>> {
  return z
    .array(schema)
    .refine(
      (items) => new Set(items.map(({ id }) => id)).size === items.length,
      {
        error: "two have the same id",
      },
    )
    .default([]);
}

/** Everything in a workspace, as one JSON document. */
export const archiveSchema = z.object({
  format: z.literal("waymark"),
  version: z.literal(ARCHIVE_VERSION),
  exportedAt: z.iso.datetime(),
  /** Whose workspace it was. */
  user: z.object({ id: z.string().max(64), name: z.string().max(60) }),
  entities: z.object({
    team: listOf(teamSchema),
    folder: listOf(folderSchema),
    project: listOf(projectSchema),
    member: listOf(memberSchema),
    section: listOf(sectionSchema),
    label: listOf(labelSchema),
    view: listOf(viewSchema),
    template: listOf(templateSchema),
    task: listOf(taskSchema),
    display: listOf(displaySchema),
    setting: listOf(settingSchema),
    comment: listOf(commentSchema),
    notification: listOf(notificationSchema),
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
    .refine(
      (tallies) =>
        tallies.reduce((sum, { count }) => sum + count, 0) <= MAX_COMPLETIONS,
      { error: "more were completed than can be" },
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
  /** How many things were left out because what they belong to is not in the archive. */
  readonly skipped: number;
}

/** The last place among some ordered things. */
function lastOrder(
  siblings: Iterable<{ readonly order: string }>,
): string | null {
  return (
    [...siblings]
      .map(({ order }) => order)
      .sort((a, b) => OrderKeys.compare(a, b))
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
    .sort(
      (a, b) => OrderKeys.compare(a.order, b.order) || a.id.localeCompare(b.id),
    )
    .map((item) => {
      last = OrderKeys.between(last, null);
      return { ...item, order: last };
    });
}

/** The kinds that get a new id. An id stands for one thing only among those of its kind. */
const RENEWED = [
  "team",
  "folder",
  "project",
  "section",
  "label",
  "view",
  "template",
  "task",
  "comment",
] as const;

/** A kind that gets a new id. */
type RenewedKind = (typeof RENEWED)[number];

/** The kind a view's address or key names, such as `project` in `project/x`; null for none. */
function kindNamed(name: string): RenewedKind | null {
  return RENEWED.find((kind) => kind === name) ?? null;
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
  /** The new id of everything that is kept, by kind. */
  readonly #ids = new Map<RenewedKind, Map<string, string>>(
    RENEWED.map((kind) => [kind, new Map()]),
  );
  readonly #inboxId: string;
  #skipped = 0;

  constructor(state: WorkspaceState, archive: Archive, options: ImportOptions) {
    this.#state = state;
    this.#archive = archive;
    this.#options = options;
    this.#inboxId = inboxOf(state)?.id ?? "";
    this.#assignIds();
  }

  /** Set the new id of something. */
  #setId(kind: RenewedKind, old: string, id: string): void {
    this.#ids.get(kind)?.set(old, id);
  }

  /**
   * Give a new id to whatever is live and belongs to something that is kept. What belongs to
   * something in the trash stays behind with it; what belongs to nothing counts as skipped.
   */
  #assignIds(): void {
    const { entities } = this.#archive;
    const held = new Map(
      RENEWED.map((kind) => [
        kind,
        new Set(entities[kind].map(({ id }) => id)),
      ]),
    );
    const keep = <T extends { id: string; deletedAt: string | null }>(
      kind: RenewedKind,
      items: readonly T[],
      ownerOf: (item: T) => readonly [RenewedKind, string] | null = () => null,
    ): void => {
      for (const item of items.filter(({ deletedAt }) => deletedAt === null)) {
        const [owner, id] = ownerOf(item) ?? [];
        if (owner === undefined || this.#id(owner, id) !== null) {
          this.#setId(kind, item.id, this.#options.newId());
        } else if (held.get(owner)?.has(id ?? "") !== true) {
          this.#skipped++;
        }
      }
    };
    keep("team", entities.team);
    keep("folder", entities.folder, ({ teamId }) => ["team", teamId]);
    keep("project", entities.project);
    for (const { id, isInbox } of entities.project) {
      if (isInbox) {
        this.#setId("project", id, this.#inboxId);
      }
    }
    keep("section", entities.section, ({ projectId }) => [
      "project",
      projectId,
    ]);
    keep("label", entities.label);
    for (const label of entities.label) {
      const existing = this.#existingLabel(label);
      if (existing !== undefined) {
        this.#setId("label", label.id, existing.id);
      }
    }
    keep("view", entities.view);
    keep("template", entities.template);
    // A task whose project is not in the archive is kept, in the Inbox.
    keep("task", entities.task, ({ projectId }) =>
      held.get("project")?.has(projectId) === true
        ? ["project", projectId]
        : null,
    );
    keep("comment", entities.comment, ({ taskId, projectId }) =>
      taskId === null ? ["project", projectId ?? ""] : ["task", taskId],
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

  /** The new id for an old one of a kind, or null when that is not kept. */
  #id(kind: RenewedKind, old: string | null | undefined): string | null {
    return this.#ids.get(kind)?.get(old ?? "") ?? null;
  }

  /** The kept items of a kind with their new ids; `fix` points their other ids at the new ones. */
  #renewed<T extends { readonly id: string }>(
    kind: RenewedKind,
    items: readonly T[],
    fix: (item: T) => Partial<T> = () => ({}),
  ): T[] {
    return items.flatMap((item) => {
      const id = this.#id(kind, item.id);
      return id === null ? [] : [{ ...item, ...fix(item), id }];
    });
  }

  /** Everything the import adds. */
  plan(): ImportPlan {
    const { entities, completions } = this.#archive;
    const inTeam = (item: {
      readonly teamId?: string | null | undefined;
    }): { teamId: string | null } => ({
      teamId: this.#id("team", item.teamId),
    });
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
    const labels = this.#renewed("label", entities.label, inTeam).filter(
      ({ id }) => !state.label.has(id),
    );
    return {
      changes: [
        ...this.#changes(
          "team",
          placedAfter(
            this.#renewed("team", entities.team),
            state.team.values(),
          ),
        ),
        ...this.#changes(
          "folder",
          this.#renewed("folder", entities.folder, (folder) => ({
            teamId: this.#id("team", folder.teamId) ?? "",
          })),
        ),
        ...this.#changes("project", this.#projects()),
        ...this.#changes("section", this.#sections()),
        ...this.#changes("label", after(labels, own(state.label))),
        ...this.#changes(
          "view",
          after(this.#renewed("view", entities.view, inTeam), own(state.view)),
        ),
        ...this.#changes(
          "template",
          after(
            this.#renewed("template", entities.template, inTeam),
            own(state.template),
          ),
        ),
        ...this.#changes("task", this.#tasks()),
        ...this.#changes("display", this.#displays()),
        ...this.#changes("setting", this.#settings()),
        ...this.#changes("comment", this.#comments()),
      ],
      completions: completions.map((tally) => ({
        ...tally,
        projectId: this.#id("project", tally.projectId),
      })),
      skipped: this.#skipped,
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
      "project",
      this.#archive.entities.project.filter(({ isInbox }) => !isInbox),
      ({ parentId, teamId, folderId }) => ({
        parentId: this.#id("project", parentId),
        teamId: this.#id("team", teamId),
        folderId:
          this.#id("team", teamId) === null
            ? null
            : this.#id("folder", folderId),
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
      "section",
      this.#archive.entities.section,
      ({ projectId }) => ({ projectId: this.#id("project", projectId) ?? "" }),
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
    const { section, task: all } = this.#archive.entities;
    const projectOf = (task: Task): string =>
      this.#id("project", task.projectId) ?? this.#inboxId;
    const sectionIn = new Map(
      section.map(({ id, projectId }) => [id, this.#id("project", projectId)]),
    );
    const parentIn = new Map(all.map((task) => [task.id, projectOf(task)]));
    const tasks = this.#renewed("task", all, (task) => {
      const projectId = projectOf(task);
      // What is not in the task's own project cannot hold it.
      const inside = (
        kind: "section" | "task",
        id: string | null,
        places: ReadonlyMap<string, string | null>,
      ): string | null =>
        places.get(id ?? "") === projectId ? this.#id(kind, id) : null;
      return {
        projectId,
        sectionId: inside("section", task.sectionId, sectionIn),
        parentId: inside("task", task.parentId, parentIn),
        assigneeId: task.assigneeId === user.id ? this.#state.userId : null,
      };
    });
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
      const target = old === undefined ? undefined : this.#renamed(kind, old);
      const id = old === undefined ? kind : `${kind}/${target ?? ""}`;
      return target === null || this.#state.display.has(id)
        ? []
        : [{ ...display, id }];
    });
  }

  /** The new id of what a key or address such as `project/x` names, or null when it is not kept. */
  #renamed(name: string, old: string): string | null {
    const kind = kindNamed(name);
    return kind === null ? null : this.#id(kind, old);
  }

  /** A view's address, with the id at its end replaced by the new one. */
  #hash(address: string): string {
    const [start = "", name = "", old = ""] = address.split("/");
    const id = this.#renamed(name, old);
    return id === null ? address : `${start}/${name}/${id}`;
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
    const comments = this.#renewed("comment", entities.comment, (comment) => {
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
        taskId: this.#id("task", comment.taskId),
        projectId: this.#id("project", comment.projectId),
        authorId: mine,
        reactions: [],
        attachments,
        body: (missing === 0
          ? body
          : `${body}\n\n(${String(missing)} attached ${missing === 1 ? "file was" : "files were"} not in the export.)`
        ).trim(),
      };
    });
    return this.#fitting(comments);
  }

  /**
   * Comments in order, each going on in others right after it when the writer's name made it
   * too long, before whatever comes next.
   */
  #fitting(comments: readonly Comment[]): Comment[] {
    const last = new Map<string | null, number>();
    return [...comments]
      .sort((a, b) => OrderKeys.compare(a.createdAt, b.createdAt))
      .flatMap((comment) => {
        const owner = comment.taskId ?? comment.projectId;
        const pieces = inPieces(comment.body, MAX_COMMENT);
        const start = Math.max(
          Date.parse(comment.createdAt),
          (last.get(owner) ?? 0) + 1,
        );
        if (pieces.length > 1 || last.has(owner)) {
          last.set(owner, start + pieces.length - 1);
        }
        return pieces.map((body, index) => ({
          ...comment,
          ...(index === 0
            ? {}
            : { id: this.#options.newId(), attachments: [] }),
          createdAt: new Date(start + index).toISOString(),
          body,
        }));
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
