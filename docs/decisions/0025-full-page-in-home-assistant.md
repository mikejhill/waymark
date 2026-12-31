# 0025. A Full Page at Home Assistant's Address

Status: Accepted, 2026-12-30.

## Context

[Inside Home Assistant](0024-home-assistant.md), Waymark is a frame in Home Assistant's page, with
its sidebar beside it, and on a phone its header above. Whoever works in Waymark all day wants
the whole tab, at the same address and with the same sign-in.

The address the frame shows also opens in a tab of its own. What fails there is the session: Home
Assistant's proxy lets requests through with a cookie that Home Assistant's own page makes and keeps
alive. It ends 15 minutes after its last use, and then even the page itself is refused.

## Decision

- **The full page is the frame's own address, in the whole tab.** A menu item goes there and back, and
  the browser remembers the choice, so Home Assistant's sidebar leads there too.
- **The page renews the session itself**, the way Home Assistant's page does: it signs in with what
  Home Assistant keeps in the browser, asks for a session for this app, and sets the cookie. It does
  so when a request is turned away, and then sends that request again.
- **The sign-in goes to Home Assistant only**, never to Waymark's server, and nothing of it is kept.
  What Home Assistant refused once is not sent again, because it can ban an address for that.
- **The page is only for whoever is signed in to Home Assistant.** Home Assistant's session outlives a
  sign-out, so the page notes which sign-in the session was made for, and starts anew when another
  one, or none, is kept. Where Home Assistant keeps none, the menu item says how to have it do so.
- **A service worker for that path keeps the page on the device**, so that it opens after the
  session has ended. Home Assistant's own worker is for the rest of the address and stays as it is.

## Alternatives Considered

| Option                                               | Why not                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| A short path such as `/waymark`, from an integration | A second program in Python, installed and updated apart from the app           |
| Home Assistant's page in a hidden frame to renew     | Loads all of Home Assistant for one cookie, seconds each time a phone wakes up |
| Back to Home Assistant whenever the session ends     | Loses what is on the screen, several times a day                               |
| Hiding Home Assistant's sidebar with its kiosk mode  | Home Assistant is still around it, and has to load first                       |
| A port of Waymark's own with Home Assistant's OAuth  | Has to be reached from outside, which the app is there to avoid                |

## Consequences

Waymark's page now reads the sign-in that Home Assistant keeps in the browser. It could before, as
both share an address, and that risk is unchanged; but it now does, in one small file.

Renewing relies on what Home Assistant's own page uses, which is not a public interface. If that
changes, the page offers the way through Home Assistant, which needs none of it. Home Assistant's
phone app signs in another way, so there the menu item opens the phone's browser instead, by a link
of Android's that carries the wish for the full page. Browsers have service workers on HTTPS only, so
at a plain HTTP address a bookmark fails once the session has ended.

Starting anew drops words that were typed and not yet saved. That is accepted: whoever signs out of
Home Assistant expects nothing of theirs to stay on the screen. After the app is removed from Home
Assistant, a bookmark still opens what the browser kept, until its site data is cleared.
