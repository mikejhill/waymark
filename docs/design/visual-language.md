# Visual Language

Status: Accepted, 2026-12-18. See decisions
[0002](../decisions/0002-visual-language.md),
[0013](../decisions/0013-clearer-controls.md), and
[0014](../decisions/0014-themes-and-typing-help.md).
This document is the source for every color, shape, and type choice in the web app; the
[UX contract](ux-contract.md) summarizes it.

## Why Phase 1 Needed a New Look

Phase 1 shipped with the default vocabulary of hosted task apps: round checkboxes ringed
in red, orange, and blue by priority; a pale gray sidebar with a tinted pill for the
active view; date text colored green for today and violet for later this week; rows
divided by hairlines; and the system sans-serif everywhere. Each choice was reasonable
alone. Together they made Waymark look like a copy of something else, and none of them
came from Waymark's own principles.

This document derives the look from the product instead: from the name, from the
philosophy, and from what the eye needs in each user flow.

## The Idea: A Route, Not a Pile

A waymark is the painted blaze on a tree or a rock that tells a hiker the trail goes
this way. Waymark's promise is about the next step, not about the size of the backlog.
So the interface reads like a trail map and a field notebook:

- **Lists are routes.** Each group (Overdue, Today, a day in Upcoming, a section in a
  project) is a leg of the route, drawn as a dashed trail line. Each task is a waymark on
  that line.
- **Markers are checkpoints.** A task's marker is a square on the line with a faint check
  inside it. Completing the task fills the square with Trail Green.
- **Paper and ink.** Light mode is warm paper with dark ink; dark mode is the same trail at
  night. Color is paint on that paper: used rarely, so it means something (P6).
- **The legend.** The sidebar is the map's legend: a dark forest panel in both themes that
  holds places (views, projects, labels), not content.
- **Notebook titles.** View titles are set in a serif, as headings in a field notebook.
  Body text stays in the system sans-serif for speed and familiarity; queries and dates
  that are typed stay monospace, because they are text you can type back (P8).

## User Flows and What the Eye Needs

| Flow           | What the user is doing                     | What must lead                                                       | How the language serves it                                                                                                                        |
| -------------- | ------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capture        | Getting a thought out before it is lost    | The capture line, always first in a view and one key away (`n`, `q`) | The capture line is the trailhead: a ruled notebook line, no box, with recognized parts painted under the text as you type (P1)                   |
| Triage         | Emptying the Inbox into projects and dates | Each task's title, then its missing details                          | Rows have no dividers and generous spacing; details sit on one quiet line in ink, so a row without a date or project looks unfinished at a glance |
| Plan the day   | Choosing what to do today                  | Overdue first, then today, in order                                  | Overdue is its own leg at the top with an ember trail line; it is the only red-family color in a normal day                                       |
| Look ahead     | Reading the week in Upcoming               | The day each task falls on                                           | Each day is a waypoint heading on one continuous route; the route makes empty days visible as gaps                                                |
| Find and focus | Running a query or a saved view            | The query behind the view, editable                                  | The query is shown in monospace on a ruled tag, the same text you would type (P2, P8)                                                             |
| Recover        | Undoing, restoring from the Trash          | What just happened and how to reverse it                             | The toast is a field card at the bottom with the action in words and Undo as its only button (P4)                                                 |

## Visual Principles

### V1. Ink First, Paint Rarely

Text, lines, and markers are ink. Color appears only for priority, overdue work, the
accent on focus and the active place, and sync trouble. A calm day shows almost no
color. This rules out colored date text for today, tomorrow, and this week: those are
written in words, in ink.

### V2. Shape and Length Before Hue

Every color-coded meaning has a second channel. Priority is a bar at the end of the row
whose length grows with priority (P1 longest, P4 none) as well as its paint, and the
marker is outlined in the same paint.
Overdue is marked by its leg and its words ("Overdue", "Yesterday"), not only by ember.
This keeps every meaning readable for people who do not see the colors and in grayscale.

### V3. Routes Over Rows

Grouping is drawn as a trail line with waypoint headings, not as rules between rows.
Sub-tasks branch off their parent's marker. This rules out hairline dividers between
tasks and zebra striping.

### V4. Owned Colors

Waymark's palette comes from the trail: forest, paper, lichen, ochre, and ember. Trail
Green is the brand accent. Priority uses ember, ochre, and slate, never the red, orange,
and blue triad common to task apps.

### V5. One Accent, Two Surfaces

Trail Green marks focus, the active place, the main action, finished work, and the brand.
It is never used for dates or priority. The legend panel and the paper surface are the only two backgrounds; overlays are
paper cards.

### V6. One Axis, Two Heights

Everything in a view hangs from the same lines. The checkbox, the waypoint, and the capture
line's plus are centered on the trail line; every title starts at the same lane; and a
view's buttons end where its capture line ends. Controls come in two heights, 36 and 28 px
(40 and 36 px for a finger), so a row of them shares its top and bottom edge. A button has a
border unless it repeats in every row. UX-42 measures this.

## Tokens

| Token                        | Light     | Dark      | Use                                        |
| ---------------------------- | --------- | --------- | ------------------------------------------ |
| Paper (`--paper`)            | `#F6F2E7` | `#101917` | Main background                            |
| Card (`--card`)              | `#FFFCF4` | `#182421` | Panel, palette, dialogs, inputs            |
| Ink (`--ink`)                | `#1E2A24` | `#EEF1EA` | Text and markers                           |
| Ink 2 (`--ink-2`)            | `#56635B` | `#ADBAB4` | Details line, headings' counts             |
| Ink 3 (`--ink-3`)            | `#5F6B65` | `#8B9A93` | Placeholders, P4 markers                   |
| Rule (`--rule`)              | `#DDD6C4` | `#293A35` | Trail lines, borders                       |
| Edge (`--edge`)              | `#C9C0AA` | `#3B504A` | Borders of buttons and fields              |
| Legend (`--legend`)          | `#17342C` | `#0B1311` | Sidebar background, both themes            |
| Legend text (`--legend-ink`) | `#E9E4D4` | `#DDE4DE` | Sidebar text                               |
| Trail Green (`--accent`)     | `#14773C` | `#5FDC7A` | Focus, active place, primary buttons, done |
| Ember (`--p1`, `--overdue`)  | `#B63C23` | `#F07A5A` | Priority 1, overdue leg, errors            |
| Ochre (`--p2`)               | `#8A5C0C` | `#E3B04B` | Priority 2, queued sync                    |
| Slate (`--p3`)               | `#526B7B` | `#8FA9B8` | Priority 3                                 |

All text pairs meet WCAG AA (4.5:1) on their background, in both themes. UX-43 checks this
on every screen.

**Palettes.** The table is Forest, the default. Lake, Heather, Dawn, Canyon, and Granite
replace every token except the priority paints, on both sides, and color the logo and the
browser tab's icon. They live in `packages/web/src/workspace/palettes.ts`; a test checks the
contrast of each. "Trail Green" elsewhere in this document means the palette's accent.

**Type.** View titles: Fraunces (variable, bundled, SIL Open Font License), 28 px,
weight 600. Body: the system UI font at 15 px, line height 1.5. Details line: 13 px.
Queries, typed dates, and keys: the system monospace font.

**Spacing.** 4, 8, 12, 16, 24, 32 px. Rows are 8 px apart; legs are 24 px apart.

**Shape.** Checkboxes are 18 px squares with a 5 px radius, 13 px in the calendar. Cards use
a 10 px radius; buttons and fields use an 8 px radius. Buttons are pills only when they are
tags.

## Components

- **Checkbox.** A square with a check that is always there: faint at rest, so it says "done"
  rather than "select", and solid green under the pointer. Its outline carries the priority
  paint, or ink for P4. Completing fills it with Trail Green, draws the check, and strikes
  the title through. Marking tasks for a bulk change never uses a checkbox; marked rows get a
  tint and a green edge.
- **Priority bar.** A 4 px bar at the row's trailing edge, painted and sized by priority
  (24, 16, and 8 px tall for P1, P2, and P3).
- **Waypoint heading.** A small filled node on the trail line, the leg's name in ink, its
  count in Ink 2. The Overdue leg's node and line are ember.
- **Trailhead (capture line).** A ruled line with a leading green plus; recognized parts
  get a painted underline and a chip below with the same paint.
- **Name list.** A card under the capture line, hung from the title lane, with the sign
  before each name. The row Enter takes has a green edge.
- **Signs.** Under the capture line, each sign that can be typed, underlined in the paint its
  chip gets.
- **Legend (sidebar).** Places as text rows; the active place has a Trail Green blaze at
  its leading edge and bold text. Counts are tabular numerals.
- **View header.** The title and, at the far edge, Share and Display as bordered buttons.
  Everything used less often is under More, grouped, with deleting last. Menu items are in
  sentence case.
- **Field card (task panel).** A card with its name and Close at the top and its actions at
  the bottom. Everything in it shares one left edge.
- **Toast.** A card at the bottom left with the action in words and an Undo button.
- **Changes Not Kept.** A card at the top right with the danger edge. Unlike a toast it stays
  until it is dismissed, because its words may be the only copy.
