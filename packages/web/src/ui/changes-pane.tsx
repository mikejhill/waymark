/** @file What is new in each version, from the changelog this copy of the app was built with. */

import { useEffect, useState, type ReactElement } from "react";

import { parseIsoDate } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { dateTextOf, releasesOf, type Release } from "../workspace/index.js";
import { VERSION } from "./version.js";

const RELEASES = "https://github.com/mikejhill/waymark/releases";

/** One version and what is new in it. */
function Version(props: {
  readonly release: Release;
  readonly state: WorkspaceState;
}): ReactElement {
  const { version, date, groups } = props.release;
  return (
    <section aria-label={`Version ${version}`}>
      <h2 className="group-heading">
        <span>{version}</span>
        <span className="count">
          {dateTextOf(props.state).full(parseIsoDate(date))}
          {version === VERSION ? " · In Use" : ""}
        </span>
      </h2>
      {groups.map(({ title, changes }) => (
        <div key={title}>
          <h3>{title}</h3>
          <ul>
            {changes.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** The page. The changelog is fetched only when someone asks for it. */
export function ChangesPane(props: {
  readonly state: WorkspaceState;
}): ReactElement {
  const [releases, setReleases] = useState<readonly Release[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    import("../../../../CHANGELOG.md?raw").then(
      (file) => {
        setReleases(releasesOf(file.default));
      },
      () => {
        setFailed(true);
      },
    );
  }, []);
  return (
    <main className="view changes" aria-label="What Is New">
      <header className="view-header">
        <h1>What Is New</h1>
      </header>
      {failed ? (
        <p className="error" role="alert">
          The list could not be loaded. Try again when you are online.
        </p>
      ) : null}
      {releases?.map((release) => (
        <Version key={release.version} release={release} state={props.state} />
      ))}
      <p className="hint">
        <a href={RELEASES} target="_blank" rel="noreferrer">
          All releases on GitHub
        </a>
      </p>
    </main>
  );
}
