/** @file What can be done on the Manage page. */

import type { Label } from "@waymark/core";
import {
  CommandRunner,
  EntityActions,
  LabelActions,
  Lookup,
  ProjectActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import type { BulkResult } from "./bulk.ts";
import { FieldActions } from "./fields.ts";
import { ManagedPlaces, type ManagedPlace } from "./manage.ts";
import type { ArrangedKind } from "./ordering.ts";

/** What can be done with several places at once. */
export type PlaceChange =
  "favorite" | "unfavorite" | "archive" | "unarchive" | "delete";

/** Changes projects, labels, and filters from the Manage page. */
export class PlaceActions {
  /** What each change says once it is made. */
  static readonly #done: Readonly<Record<PlaceChange, string>> = {
    favorite: "Added to favorites:",
    unfavorite: "Removed from favorites:",
    archive: "Archived",
    unarchive: "Unarchived",
    delete: "Deleted",
  };
  /** What a kind of place is called, and several of them. */
  static readonly #nouns: Readonly<
    Record<ArrangedKind, readonly [string, string]>
  > = {
    project: ["project", "projects"],
    label: ["label", "labels"],
    view: ["filter", "filters"],
  };

  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** The changes that can be made to some of the places, in the order their buttons stand. */
  static changesFor(places: readonly ManagedPlace[]): PlaceChange[] {
    const can = (change: PlaceChange): boolean =>
      places.some((place) => PlaceActions.#takes(place, change));
    return [
      ...(["favorite", "unfavorite"] as const).filter(can).slice(0, 1),
      ...(["archive", "unarchive", "delete"] as const).filter(can),
    ];
  }

  /** Those of the places a change fits, and that the user may change so. */
  static fitting(
    places: readonly ManagedPlace[],
    change: PlaceChange,
  ): ManagedPlace[] {
    return places.filter((place) => PlaceActions.#takes(place, change));
  }

  /** "3 projects", or the name of a single one. */
  static namesOf(places: readonly ManagedPlace[]): string {
    const [first] = places;
    if (first === undefined || places.length === 1) {
      return first?.title ?? "nothing";
    }
    const isOneKind = places.every(({ kind }) => kind === first.kind);
    return `${String(places.length)} ${isOneKind ? PlaceActions.#nouns[first.kind][1] : "places"}`;
  }

  /** Change several places at once, leaving out those it does not fit. */
  change(places: readonly ManagedPlace[], change: PlaceChange): BulkResult {
    const fitting = PlaceActions.fitting(places, change);
    // One after another: a task can have two of the labels, and a project be inside another.
    let { state } = this.#context;
    const commands = fitting.flatMap((place) => {
      const made = new PlaceActions({ ...this.#context, state }).#changeOne(
        place,
        change,
      );
      for (const command of made) {
        ({ state } = CommandRunner.applyTo(state, command));
      }
      return made;
    });
    return commands.length === 0
      ? { ok: false, error: "This cannot be changed here." }
      : {
          ok: true,
          commands,
          label: `${PlaceActions.#done[change]} ${PlaceActions.namesOf(fitting)}${change === "delete" ? PlaceActions.#alongText(this.#context.state, state, fitting) : ""}`,
        };
  }

  /** Give a label another name, also on the tasks that have it, or say why it cannot have it. */
  renameLabel(label: Label, typed: string): BulkResult {
    const name = FieldActions.labelName(typed);
    if (name === null) {
      return { ok: false, error: "A label is one word without spaces." };
    }
    if (new ManagedPlaces(this.#context.state).isLabelTaken(name, label.id)) {
      return { ok: false, error: `There is already a label named @${name}.` };
    }
    return {
      ok: true,
      commands: new LabelActions(this.#context).rename(label, name),
      label: `Renamed @${label.name} to @${name}`,
    };
  }

  /** Give a place another name, or say why it cannot have it. */
  rename({ kind, id, name }: ManagedPlace, typed: string): BulkResult {
    if (kind !== "label") {
      return {
        ok: true,
        commands: new EntityActions(this.#context).rename(kind, id, typed),
        label: `Renamed ${name} to ${typed}`,
      };
    }
    const label = this.#context.state.label.get(id);
    return label === undefined
      ? { ok: false, error: "This label is gone." }
      : this.renameLabel(label, typed);
  }

  /** Whether a change would do anything to a place, and is the user's to make. */
  static #takes(place: ManagedPlace, change: PlaceChange): boolean {
    switch (change) {
      case "favorite":
        return !place.favorite && !place.archived;
      case "unfavorite":
        return place.favorite;
      case "archive":
        return place.kind === "project" && place.ends && !place.archived;
      case "unarchive":
        return place.ends && place.archived;
      case "delete":
        return place.ends;
    }
  }

  /** Commands changing one place; none when it is gone already, as with the project it was in. */
  #changeOne({ kind, id }: ManagedPlace, change: PlaceChange): Command[] {
    const { state } = this.#context;
    if (state[kind].get(id)?.deletedAt !== null) {
      return [];
    }
    switch (change) {
      case "favorite":
      case "unfavorite":
        return new EntityActions(this.#context).toggleFavorite(kind, id);
      case "archive":
      case "unarchive":
        return new ProjectActions(this.#context).setArchived(
          id,
          change === "archive",
        );
      case "delete": {
        const label = kind === "label" ? state.label.get(id) : undefined;
        return label === undefined
          ? new EntityActions(this.#context).trash(kind, id)
          : new LabelActions(this.#context).delete(label);
      }
    }
  }

  /** What went to the trash inside the deleted projects without being picked: ", with 2 projects inside". */
  static #alongText(
    before: WorkspaceState,
    after: WorkspaceState,
    picked: readonly ManagedPlace[],
  ): string {
    const gone =
      Lookup.live(before.project).length - Lookup.live(after.project).length;
    const along = gone - picked.filter(({ kind }) => kind === "project").length;
    return along > 0
      ? `, with ${String(along)} ${PlaceActions.#nouns.project[along === 1 ? 0 : 1]} inside`
      : "";
  }
}
