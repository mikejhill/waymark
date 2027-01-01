# Brand

**Waymark** is a marker along a trail that shows the way forward. Each task is a
waymark: a small, visible step on the path you are taking. The mark is a trail
sign that comes in from the left and points onward, with the check of a finished task on it.
The interface around it is neutral; see the [design guide](../design/design-guide.md).

## Assets

| File                                       | Use                                                                               |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| `icon.svg`                                 | Square master; the source of every raster                                         |
| `wordmark-light.svg`, `wordmark-dark.svg`  | Icon and name for light and dark surfaces; letters are drawn paths, not font text |
| `icon-<size>.png`                          | Transparent exports at 16, 24, 32, 48, 64, 128, 256, and 512 px                   |
| `wordmark-light.png`, `wordmark-dark.png`  | 2x raster wordmarks                                                               |
| `waymark.ico`                              | Multi-size favicon                                                                |
| `social-preview.svg`, `social-preview.png` | 1280x640 repository social image                                                  |

Runtime copies: the web app serves `icon.svg`, `icon-192` and `icon-512` equivalents,
and `waymark.ico` from `packages/web/public/`, and Home Assistant
shows `icon.png` and `logo.png` from `home-assistant/`. The script below writes them too. The Android
app draws the sign in `ic_launcher_foreground.xml` and `ic_notice.xml`, by hand.

## Design Rules

- Ground: Night `#131A3A`. Sign: Signal Blue `#4A64F2`. Check: white. Interface accent:
  Cobalt `#2C46D8`.
- Wordmark: Manrope ExtraBold, drawn as paths. Text is `#14182B` on light surfaces and
  `#ECEEF7` on dark ones, where the ground is `#252C52` so that it stays visible. Nothing
  else changes between the variants.
- The name is Waymark in the wordmark and in prose, and `waymark` in packages and commands.
- The icon has no text and reads at 16 px.

## Regenerate

```bash
bash scripts/export-brand.sh
```

Requires Inkscape 1.x and ImageMagick 7. Never edit exported files by hand.
