/** @file The Browse page: every list of places, and which of them the sidebar shows. */

import type { ReactElement } from "react";

import type { WorkspaceState } from "@waymark/sync";

import { teamsOf, type ViewRef } from "../workspace/index.js";
import { usePlaceDrops } from "./place-drops.js";
import {
  ArchivedProjects,
  Filters,
  Labels,
  Library,
  Projects,
} from "./place-lists.js";
import { BrowseTeam } from "./team-places.js";

/** The page. */
export function BrowsePane(props: {
  readonly state: WorkspaceState;
  readonly viewRef: ViewRef;
}): ReactElement {
  const places = {
    state: props.state,
    current: props.viewRef,
    browsing: true,
  };
  const drops = usePlaceDrops();
  return (
    <main className="view" aria-label="Browse">
      <header className="view-header">
        <h1>Browse</h1>
      </header>
      <div className="browse" {...drops}>
        <Projects {...places} />
        <Filters {...places} />
        <Labels {...places} />
        {teamsOf(props.state).map((team) => (
          <BrowseTeam key={team.id} {...places} team={team} />
        ))}
        <Library {...places} />
        <ArchivedProjects {...places} />
      </div>
    </main>
  );
}
