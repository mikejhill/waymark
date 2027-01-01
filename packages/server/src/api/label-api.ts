/** @file Labels, as the API offers them. */

import { LabelNames, Lookup } from "@waymark/sync";
import type { z } from "zod";

import type { WorkspaceService } from "../workspace/index.ts";
import type { Edits } from "./edits.ts";
import { Finder } from "./finder.ts";
import { Pages } from "./pages.ts";
import type { ApiSchemas, Page } from "./schemas.ts";
import { ApiViews } from "./views.ts";

/** Lists and adds labels. */
export class LabelApi {
  readonly #workspace: WorkspaceService;
  readonly #edits: Edits;

  constructor(workspace: WorkspaceService, edits: Edits) {
    this.#workspace = workspace;
    this.#edits = edits;
  }

  /** Labels. */
  list(
    userId: string,
    filter: z.output<typeof ApiSchemas.pageFilter>,
  ): Page<object> {
    const state = this.#workspace.state(userId);
    return Pages.of(Lookup.live(state.label), filter, (label) =>
      ApiViews.label(label),
    );
  }

  /** Add a label, or return the one that already has the name. */
  add(userId: string, name: string): object {
    const state = this.#edits.act(userId, (context) =>
      new LabelNames(context).add(name),
    );
    const label = Lookup.live(state.label).find(
      (item) => item.name.toLowerCase() === name.toLowerCase(),
    );
    if (label === undefined) {
      throw Finder.missing("label");
    }
    return ApiViews.label(label);
  }
}
