/** @file Markdown drawn as elements: nothing in a text is ever used as HTML, so none of it can run (P5). */

import { Marked, type MarkedToken, type Token, type Tokens } from "marked";
import {
  createContext,
  Fragment,
  useContext,
  useMemo,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from "react";

import { MarkdownLists } from "../workspace/index.ts";

/** A link; one that leaves the app opens beside it, and tells the site nothing about it. */
function Link(props: {
  readonly href: string;
  readonly title: string | undefined;
  readonly children: ReactNode;
}): ReactElement {
  const { children, title } = props;
  const href = MarkdownDrawing.safeHref(props.href);
  if (href === null) {
    return <>{children}</>;
  }
  return href.startsWith("#") ? (
    <a href={href} title={title}>
      {children}
    </a>
  ) : (
    <a href={href} title={title} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** A heading, below those of the page it is on. */
function Heading(props: {
  readonly level: number;
  readonly children: ReactNode;
}): ReactElement {
  const { level, children } = props;
  if (level === 1) {
    return <h4>{children}</h4>;
  }
  return level === 2 ? <h5>{children}</h5> : <h6>{children}</h6>;
}

/** A list, with the boxes of one that has them. */
function List(props: {
  readonly token: Tokens.List;
  readonly depth: number;
}): ReactElement {
  const { token, depth } = props;
  const items = token.items.map((item, index) => (
    <li key={index} className={item.task ? "ticked" : undefined}>
      {MarkdownDrawing.drawAll(item.tokens, depth)}
    </li>
  ));
  return token.ordered ? (
    <ol start={token.start === "" ? 1 : token.start}>{items}</ol>
  ) : (
    <ul>{items}</ul>
  );
}

/** A table, which scrolls by itself when it is wider than its place. */
function Table(props: {
  readonly token: Tokens.Table;
  readonly depth: number;
}): ReactElement {
  const { token, depth } = props;
  const look = (cell: Tokens.TableCell): HTMLAttributes<HTMLElement> =>
    cell.align === null ? {} : { style: { textAlign: cell.align } };
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {token.header.map((cell, index) => (
              <th key={index} {...look(cell)}>
                {MarkdownDrawing.drawAll(cell.tokens, depth)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {token.rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, at) => (
                <td key={at} {...look(cell)}>
                  {MarkdownDrawing.drawAll(cell.tokens, depth)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What ticking the boxes of a text needs: which one each is, and what to do. */
interface Ticking {
  readonly boxes: readonly Token[];
  readonly onTick: (index: number) => void;
}

/** The boxes of the text around a box, or null where they cannot be ticked. */
// eslint-disable-next-line no-restricted-syntax -- React shares a context by the constant that holds it
const TickingContext = createContext<Ticking | null>(null);

/** A box of a checklist, which can be ticked where the text can be changed. */
function Box(props: { readonly token: Tokens.Checkbox }): ReactElement {
  const ticking = useContext(TickingContext);
  const index = ticking?.boxes.indexOf(props.token) ?? -1;
  return (
    <input
      type="checkbox"
      checked={props.token.checked}
      disabled={index === -1}
      aria-label="Done"
      onChange={() => {
        ticking?.onTick(index);
      }}
    />
  );
}

/** Draws Markdown as elements, never as HTML from a text. */
class MarkdownDrawing {
  /** A text longer than this is shown as it is, so that a page of it cannot hold up the app. */
  static readonly #longest = 50_000;
  /** Lists and quotes deeper than this are shown as they were typed. */
  static readonly #deepest = 12;
  /** Every kind of token, for telling them from those of extensions. */
  static readonly #known: ReadonlySet<string> = new Set<MarkedToken["type"]>([
    "blockquote",
    "br",
    "checkbox",
    "code",
    "codespan",
    "def",
    "del",
    "em",
    "escape",
    "heading",
    "hr",
    "html",
    "image",
    "link",
    "list",
    "list_item",
    "paragraph",
    "space",
    "strong",
    "table",
    "text",
  ]);

  /** Reads Markdown, and `++words++` for underlining, as a title has it. */
  static readonly #marked = new Marked({
    gfm: true,
    breaks: true,
    extensions: [
      {
        name: "underline",
        level: "inline",
        start: (text) => text.search(/(?<![\p{L}\p{N}+])\+\+(?=[^\s+])/u),
        tokenizer(text) {
          const found =
            /^\+\+(?=[^\s+])(.{0,500}?[^\s+])\+\+(?![\p{L}\p{N}+])/u.exec(text);
          const words = found?.[1];
          return words === undefined
            ? undefined
            : {
                type: "underline",
                raw: found?.[0] ?? "",
                tokens: this.lexer.inlineTokens(words),
              };
        },
      },
    ],
  });

  /** Where a link may lead: a site, a mail address, a phone number, or a place in the app. */
  static safeHref(href: string): string | null {
    return /^(?:https?:\/\/|mailto:|tel:|#\/)/i.test(href) ? href : null;
  }

  /** Several tokens, one after another. */
  static drawAll(tokens: readonly Token[], depth: number): ReactNode {
    return tokens.map((token, index) => (
      <Fragment key={index}>{MarkdownDrawing.#draw(token, depth)}</Fragment>
    ));
  }

  /** The parts of a text, or null for one that is too much to read. */
  static partsOf(text: string): readonly Token[] | null {
    if (text.length > MarkdownDrawing.#longest) {
      return null;
    }
    try {
      return MarkdownDrawing.#marked.lexer(text);
    } catch {
      // Thousands of nested quotes, for one, are more than it can go into.
      return null;
    }
  }

  /** The boxes among some tokens, in the order they are drawn. */
  static boxesOf(tokens: readonly Token[]): Token[] {
    return tokens.flatMap((token) => {
      if (!MarkdownDrawing.#isKnown(token)) {
        return [];
      }
      if (token.type === "checkbox") {
        return [token];
      }
      if (token.type === "list") {
        return token.items.flatMap((item) =>
          MarkdownDrawing.boxesOf(item.tokens),
        );
      }
      return "tokens" in token
        ? MarkdownDrawing.boxesOf(token.tokens ?? [])
        : [];
    });
  }

  /** Whether a token is one of Markdown's own, as all are without extensions. */
  static #isKnown(token: Token): token is MarkedToken {
    return MarkdownDrawing.#known.has(token.type);
  }

  /** One token as an element. */
  // eslint-disable-next-line complexity -- One case for each kind of Markdown, none of them with a branch of its own.
  static #draw(token: Token, depth: number): ReactNode {
    if (token.type === "underline" && "tokens" in token) {
      return <u>{MarkdownDrawing.drawAll(token.tokens ?? [], depth + 1)}</u>;
    }
    if (!MarkdownDrawing.#isKnown(token) || depth > MarkdownDrawing.#deepest) {
      return token.raw;
    }
    const next = depth + 1;
    switch (token.type) {
      case "blockquote":
        return (
          <blockquote>{MarkdownDrawing.drawAll(token.tokens, next)}</blockquote>
        );
      case "br":
        return <br />;
      case "checkbox":
        return <Box token={token} />;
      case "code":
        return (
          <pre>
            <code>{token.text}</code>
          </pre>
        );
      case "codespan":
        return <code>{token.text}</code>;
      case "del":
        return <del>{MarkdownDrawing.drawAll(token.tokens, next)}</del>;
      case "em":
        return <em>{MarkdownDrawing.drawAll(token.tokens, next)}</em>;
      case "strong":
        return <strong>{MarkdownDrawing.drawAll(token.tokens, next)}</strong>;
      case "heading":
        return (
          <Heading level={token.depth}>
            {MarkdownDrawing.drawAll(token.tokens, next)}
          </Heading>
        );
      case "hr":
        return <hr />;
      case "link":
        return (
          <Link href={token.href} title={token.title ?? undefined}>
            {MarkdownDrawing.drawAll(token.tokens, next)}
          </Link>
        );
      case "image":
        // A picture from elsewhere would tell its site who looks, so it is only linked to.
        return (
          <Link href={token.href} title={token.title ?? undefined}>
            {token.text === "" ? token.href : token.text}
          </Link>
        );
      case "list":
        return <List token={token} depth={next} />;
      case "list_item":
        return MarkdownDrawing.drawAll(token.tokens, next);
      case "paragraph":
        return <p>{MarkdownDrawing.drawAll(token.tokens, next)}</p>;
      case "table":
        return <Table token={token} depth={next} />;
      case "text":
        return "tokens" in token
          ? MarkdownDrawing.drawAll(token.tokens, next)
          : token.text;
      case "escape":
      case "html":
        return token.text;
      case "def":
      case "space":
        return null;
    }
  }
}

/** A text with its Markdown. */
export function Markdown(props: {
  readonly text: string;
  /** Called with a box that is ticked, counted from the first. */
  readonly onTick?: (index: number) => void;
}): ReactElement {
  const { text, onTick } = props;
  const parts = useMemo(() => MarkdownDrawing.partsOf(text), [text]);
  const boxes = useMemo(() => MarkdownDrawing.boxesOf(parts ?? []), [parts]);
  // Where the text cannot be told to have the same ones, none of them is for ticking.
  const ticking =
    onTick === undefined || boxes.length !== MarkdownLists.boxCount(text)
      ? null
      : { boxes, onTick };
  return (
    <TickingContext value={ticking}>
      <div className={parts === null ? "markdown plain" : "markdown"}>
        {parts === null ? text : MarkdownDrawing.drawAll(parts, 0)}
      </div>
    </TickingContext>
  );
}
