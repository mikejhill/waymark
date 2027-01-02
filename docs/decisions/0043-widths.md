# 0043. Pages Ask How Wide They Are

Status: Accepted, 2027-01-02.

## Context

The styles asked for the width of the window in about thirty places, with six different sizes. What is on a
page does not have the window, though: the sidebar takes 256 px of it, and an open task a third. In a window
of 957 px, Help put its contents and two columns of shortcuts in 590 px, with one word on a line. Nothing
noticed, as the tests looked only at a wide window and a phone.

## Decision

- **What has room is what is asked.** The page, the details of a task, and each dialog are containers
  (`container-type: inline-size`), and what is in them asks with `@container`.
- **Three sizes, and no others**, in rem, so that larger text counts as less room:

  | Name   | Width        | What fits                                               |
  | ------ | ------------ | ------------------------------------------------------- |
  | Narrow | under 30 rem | One column; a value goes below its label                |
  | Medium | under 44 rem | Two short columns; a table of facts becomes blocks      |
  | Wide   | from 52 rem  | Something beside the text, such as the contents of Help |

- **Only the shell asks for the window**, at two sizes: under 760 px it is a phone, with the bar and with cards that
  come up from the bottom, and under 1080 px the sidebar makes room for an open task. `Phone.isNarrow` uses
  the first. `pointer: coarse` is for what a finger needs, whatever the width.
- **Columns come from what is in them**: `repeat(auto-fit, minmax(min(100%, Nrem), 1fr))`, or `columns` with a
  width, where N is what the longest row needs. A label keeps its room, and the value wraps below it.
- **On a phone the window is the container.** A page and a dialog are as wide as it there. Until 2025, browsers
  placed what is fixed by the container around it, and the cards would have been at the end of the page.

### For a New Screen

1. Build it in one column. Let rows wrap, and columns make themselves.
2. Use `@container` with one of the three sizes only where that is not enough.
3. Add it to the places in `e2e/widths.spec.ts`, with the longest names it can get.

## Alternatives Considered

| Option                                    | Why not                                                                     |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| Other sizes in the `@media` rules         | Wrong again with an open task, or when the sidebar changes                  |
| Measure the page with a script            | Moves after it is drawn, and has to be kept in step with the styles         |
| Fold the sidebar away in a smaller window | Helps one case, and hides what is used most; the page would still not adapt |

## Consequences

- A test walks every page, layout, and dialog at nine widths from 320 to 1600 px, with long names. It fails
  for what scrolls sideways, is cut off or covered, or has fewer than 12 letters on a line. It found the audit
  trail and the list of sessions squeezed as well.
- The same test opens menus and a field beside a row on a screen of a usual height, and checks that they are on it.
- A week keeps 4.5 rem for each day, and is moved sideways where seven do not fit; the hours stay. What is in a day is not
  part of the test, as a day is narrow by nature.
- In a browser from before 2025, a menu at the pointer opens further to the right than it should in a wide window.
