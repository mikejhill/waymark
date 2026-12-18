# Brand

**Waymark** is a marker along a trail that shows the way forward. Each task is a
waymark: a small, visible step on the path you are taking. The mark is a completed
check followed by a dot, the next waymark ahead.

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
and `waymark.ico` from `packages/web/public/`.

## Design Rules

- Accent: Trail Green `#0E7C66`. Mark: white `#FFFFFF`.
- Wordmark text: `#1B1F23` on light surfaces, `#F2F4F5` on dark surfaces. Nothing
  else changes between the variants.
- The name is lowercase in the wordmark, `waymark` in packages and commands, and
  Waymark in prose.
- The icon has no text and reads at 16 px.

## Regenerate

```bash
bash scripts/export-brand.sh
```

Requires Inkscape 1.x and ImageMagick 7. Never edit exported files by hand.
