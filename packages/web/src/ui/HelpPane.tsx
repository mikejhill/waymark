/** @file The Help screen: how to type a task, find tasks, use the keyboard, and what each part does. */

import { useEffect, useState, type ReactElement, type ReactNode } from "react";

import { HelpTopics, Routes, SyntaxGuide } from "../workspace/index.ts";
import { FoldMark } from "./Icons.tsx";
import { ShortcutTables } from "./ShortcutsList.tsx";

const RELEASES = "https://github.com/mikejhill/waymark/releases";

/** What the parts of the page are called. */
class HelpParts {
  static readonly #titles: ReadonlyMap<string, string> = new Map([
    ["typing", "Typing a Task"],
    ["finding", "Finding Tasks"],
    ["keys", "Keyboard Shortcuts"],
    ...HelpTopics.all.map(({ id, title }) => [id, title] as const),
  ]);

  /** The title of a part. */
  static titleOf(id: string): string {
    return HelpParts.#titles.get(id) ?? "";
  }

  /** Go to a part. */
  static show(id: string): void {
    document.getElementById(`help-${id}`)?.scrollIntoView();
  }
}

/** One part of the page. */
function Part(props: {
  readonly id: string;
  readonly children: ReactNode;
}): ReactElement {
  const title = HelpParts.titleOf(props.id);
  return (
    <section id={`help-${props.id}`} aria-label={title}>
      <h2>{title}</h2>
      {props.children}
    </section>
  );
}

/** Everything a task line understands. */
function Typing(): ReactElement {
  return (
    <Part id="typing">
      <p>
        Type everything in one line:{" "}
        <code>Pay rent tomorrow 9am #Home p1 @bills</code>. What Waymark
        understands is underlined. Put <code>\</code> before a word, or press
        its ×, to keep it as plain text.
      </p>
      <table className="help-table">
        <thead>
          <tr>
            <th scope="col">Type</th>
            <th scope="col">To</th>
            <th scope="col">For Example</th>
          </tr>
        </thead>
        <tbody>
          {SyntaxGuide.task.map(({ type, kind, meaning, examples }) => (
            <tr key={type}>
              <td>
                <code className={`sign tok-${kind}`}>{type}</code>
              </td>
              <td>{meaning}</td>
              <td>
                {examples.map((example) => (
                  <code key={example} className="example">
                    {example}
                  </code>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        In titles: <code>**bold**</code>, <code>*italic*</code>,{" "}
        <code>++underline++</code>, <code>~~strike~~</code>, and{" "}
        <code>`code`</code>. In descriptions also <code># Heading</code>,{" "}
        <code>- list</code>, <code>1. list</code>, <code>- [ ] box</code>,{" "}
        <code>&gt; quote</code>, and <code>[name](https://…)</code>.
      </p>
    </Part>
  );
}

/** The filter language, with each example one press away. */
function Finding(): ReactElement {
  return (
    <Part id="finding">
      <p>
        <kbd>/</kbd> searches for everything. Begin with <code>#</code> for
        projects, <code>@</code> for labels, or <code>&gt;</code> for commands.
        It also runs the filters below: press one to try it, and choose Save as
        Filter to keep it.
      </p>
      <table className="help-table">
        <thead>
          <tr>
            <th scope="col">Filter</th>
            <th scope="col">Finds</th>
          </tr>
        </thead>
        {SyntaxGuide.filter.map(({ title, rows }) => (
          <tbody key={title}>
            <tr>
              <th scope="rowgroup" colSpan={2} className="help-group">
                {title}
              </th>
            </tr>
            {rows.map(({ query, also = [], meaning }) => (
              <tr key={query}>
                <td>
                  {[query, ...also].map((each) => (
                    <a
                      key={each}
                      className="example"
                      href={Routes.hashOf({ kind: "query", query: each })}
                    >
                      <code>{each}</code>
                    </a>
                  ))}
                </td>
                <td>{meaning}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </Part>
  );
}

/** Every key. */
function Keys(): ReactElement {
  return (
    <Part id="keys">
      <p>
        Press <kbd>?</kbd> on any page to see these without leaving it.
      </p>
      <ShortcutTables />
    </Part>
  );
}

/** What there is to say about one feature. */
function Topic({ id }: { readonly id: string }): ReactElement {
  const points = HelpTopics.all.find((topic) => topic.id === id)?.points ?? [];
  return (
    <Part id={id}>
      <dl className="help-points">
        {points.map(([about, text]) => (
          <div key={about}>
            <dt>{about}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
    </Part>
  );
}

/** A part by its id. */
function PartOf({ id }: { readonly id: string }): ReactElement {
  switch (id) {
    case "typing":
      return <Typing />;
    case "finding":
      return <Finding />;
    case "keys":
      return <Keys />;
    default:
      return <Topic id={id} />;
  }
}

/** The contents, in groups: beside the page where there is room, and staying there, or over it, to be folded away. */
function Contents(): ReactElement {
  const [isFolded, setFolded] = useState(false);
  return (
    <nav className="help-contents" aria-label="Contents">
      <button
        type="button"
        className="quiet help-fold"
        aria-expanded={!isFolded}
        aria-controls="help-groups"
        onClick={() => {
          setFolded(!isFolded);
        }}
      >
        <FoldMark folded={isFolded} />
        Contents
      </button>
      <div id="help-groups" className="help-groups" hidden={isFolded}>
        {HelpTopics.groups.map(({ title, parts }) => (
          <div key={title} role="group" aria-label={title}>
            <h3>{title}</h3>
            <ul>
              {parts.map((id) => (
                <li key={id}>
                  <a
                    href={Routes.hashOf({ kind: "help", part: id })}
                    onClick={() => {
                      // Also when it is the part that was asked for last.
                      HelpParts.show(id);
                    }}
                  >
                    {HelpParts.titleOf(id)}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

/** The Help screen. */
export function HelpPane(props: {
  /** The part to show first, if one was asked for. */
  readonly part: string | undefined;
}): ReactElement {
  const { part } = props;
  useEffect(() => {
    if (part !== undefined) {
      HelpParts.show(part);
    }
  }, [part]);
  return (
    <main className="view help" aria-label="Help">
      <header className="view-header">
        <h1>Help</h1>
      </header>
      <div className="help-page">
        <Contents />
        <div>
          {HelpTopics.groups
            .flatMap(({ parts }) => parts)
            .map((id) => (
              <PartOf key={id} id={id} />
            ))}
        </div>
      </div>
      <p className="hint">
        Waymark {import.meta.env.APP_VERSION}.{" "}
        <a href={RELEASES} target="_blank" rel="noreferrer">
          What changed in each version
        </a>
      </p>
    </main>
  );
}
