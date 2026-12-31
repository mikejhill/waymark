/** @file The Help screen: how to type a task, find tasks, use the keyboard, and what each part does. */

import { useEffect, type ReactElement, type ReactNode } from "react";

import { HelpTopics, Routes, SyntaxGuide } from "../workspace/index.ts";
import { ShortcutTables } from "./ShortcutsList.tsx";

const RELEASES = "https://github.com/mikejhill/waymark/releases";

/** The parts of the page, in order. */
class HelpParts {
  static readonly all: readonly (readonly [string, string])[] = [
    ["typing", "Typing a Task"],
    ...HelpTopics.all.map(({ id, title }) => [id, title] as const),
    ["finding", "Finding Tasks"],
    ["keys", "Keyboard Shortcuts"],
  ];
}

/** One part of the page. */
function Part(props: {
  readonly id: string;
  readonly children: ReactNode;
}): ReactElement {
  const title = HelpParts.all.find(([id]) => id === props.id)?.[1] ?? "";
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
        Type a task the way you would say it, with its details in the same line:{" "}
        <code>Pay rent tomorrow 9am #Home p1 @bills</code>. What Waymark
        understands is underlined as you type and shown in the fields below the
        line. The × there keeps it as plain text instead.
      </p>
      <p>
        After <code>#</code>, <code>@</code>, <code>/</code>, or <code>+</code>,
        a list shows the names you can pick. Choose with the arrow keys and
        Enter or Tab, or keep typing. If a project or section does not exist
        yet, the list offers to create it.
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
        To keep a word from being read as a detail, put a backslash before it:{" "}
        <code>Call about the \friday meeting</code>.
      </p>
      <p>
        Every detail can also be picked in the fields under the line, which show
        what the task will be. Tab goes on to its description, and then to its
        sub-tasks, whose lines read the same details.
      </p>
      <p>
        Descriptions show Markdown: <code>**bold**</code>, <code>*italic*</code>
        , <code>`code`</code>, <code># Heading</code>, <code>- list</code>,{" "}
        <code>1. list</code>, <code>- [ ] box</code>, <code>&gt; quote</code>,
        and <code>[name](https://…)</code>. Press one to edit it.
      </p>
    </Part>
  );
}

/** The filter language, with each example one press away. */
function Finding(): ReactElement {
  return (
    <Part id="finding">
      <p>
        Search, or <kbd>/</kbd>, finds places, commands, and tasks. Begin with{" "}
        <code>#</code> for projects only, <code>@</code> for labels, or{" "}
        <code>&gt;</code> for commands. It also runs filters. This is everything
        a filter can say. Press one to try it, and keep it with Save as Filter,
        or write a new one in <a href="#/manage/filters">Manage</a>.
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

/** The Help screen. */
export function HelpPane(props: {
  /** The part to show first, if one was asked for. */
  readonly part: string | undefined;
}): ReactElement {
  const { part } = props;
  useEffect(() => {
    if (part !== undefined) {
      document.getElementById(`help-${part}`)?.scrollIntoView();
    }
  }, [part]);
  return (
    <main className="view help" aria-label="Help">
      <header className="view-header">
        <h1>Help</h1>
      </header>
      <nav className="help-parts" aria-label="On This Page">
        {HelpParts.all.map(([id, title]) => (
          <button
            key={id}
            type="button"
            className="small"
            onClick={() => {
              document.getElementById(`help-${id}`)?.scrollIntoView();
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      <Typing />
      {HelpTopics.all.map(({ id, points }) => (
        <Part key={id} id={id}>
          <ul>
            {points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </Part>
      ))}
      <Finding />
      <Keys />
      <p className="hint">
        Waymark {import.meta.env.APP_VERSION}.{" "}
        <a href={RELEASES} target="_blank" rel="noreferrer">
          What changed in each version
        </a>
      </p>
    </main>
  );
}
