# 0037. Cobalt and the Trail Sign

Status: Accepted, 2027-01-01. Changes the logo, the default colors, and the type of the
[design guide](../design/design-guide.md). The name Waymark stays.

## Context

The logo, two upright blazes, read as a bar chart. The default look was gray with green on green, and
nothing but the green told it from other apps. The owner asked for a new logo, colors, and overall style,
and chose among three drawn directions.

## Decision

- **The logo is a trail sign with a check on it.** It points onward and holds the sign of a finished
  task, and it reads at 16 px.
- **Cobalt is the default palette.** The other six stay, and whoever chose one keeps it. Whoever chose
  none gets Cobalt.
- **The sidebar is dark in both themes**, on the ground of the palette's logo. It has a dark color scheme
  of its own, so all in it takes the dark side of every color.
- **Main buttons have a fill of their own** (`--fill`), because an accent that is light enough for text on
  a dark page is too pale for a button there.
- **Today is cobalt and the coming week teal**, as today was green because the accent was.
- **Manrope is the typeface**, with heavier and larger titles. It comes with the app (38 KB, SIL Open Font
  License), so nothing is loaded from elsewhere, and it is kept for use without a connection.

## Alternatives Considered

| Option                             | Why not                                                           |
| ---------------------------------- | ----------------------------------------------------------------- |
| A W made of two checks, in cobalt  | Close to the double check that messengers show for a read message |
| The trail sign in yellow and black | The most distinct, but the owner preferred the blue               |
| A stride in petrol and coral       | Its mark was drawn for another name                               |
| Another name (Waypost, Legwork)    | A rename touches every package and client for a small gain        |

## Consequences

Blue is common among task apps, so the sign, not the color, has to set Waymark apart. An installed app
keeps its old icon until the browser or the phone refreshes it.
