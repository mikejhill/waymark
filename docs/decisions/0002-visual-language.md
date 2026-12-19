# 0002. Adopt the Trail Map Visual Language

Status: Replaced by [decision 0015](0015-quiet-interface.md), 2026-12-18.

## Context

The Phase 1 web app used the conventional look of hosted task apps: round priority
checkboxes in red, orange, and blue, a pale gray sidebar, colored date text, and rows
divided by hairlines. It worked, but it did not look like Waymark, and its choices did
not come from the product's principles. The owner asked for a look unique to Waymark,
derived from its user flows, principles, and philosophy.

## Decision

Adopt the trail map visual language described in
its own document: lists drawn as routes with waymarks,
blaze-shaped markers, paper and ink surfaces with a dark legend sidebar, an owned palette
(forest, paper, ember, ochre, slate), serif view titles, and priority shown by both paint
and bar length. Replace the icon's check mark with two blazes, the one reached and the
next one ahead.

## Alternatives Considered

| Option                                        | Why not                                                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Keep the layout, change only the accent color | The resemblance came from shapes and structure, not from one color                                                       |
| A minimal monochrome look with no metaphor    | Calm, but generic; it gives users nothing to remember the product by                                                     |
| A board-first layout as the default           | Boards suit some projects, but the list is the core of capture and planning; boards arrive as a layout option in Phase 2 |

## Consequences

The web app bundles one font (Fraunces, SIL Open Font License, about 100 KB). Screens,
screenshots, and brand assets change once, before the first public release. New
components must use the tokens and rules in the visual language document; a new color
needs a decision record.
