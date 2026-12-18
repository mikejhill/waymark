#!/usr/bin/env bash
# Regenerate every raster brand asset from the SVG masters in docs/brand.
# Requires Inkscape 1.x and ImageMagick 7 on PATH.
set -euo pipefail

brand_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/../docs/brand" && pwd)"
cd "$brand_dir"

for size in 16 24 32 48 64 128 256 512; do
  inkscape icon.svg --export-type=png -w "$size" -h "$size" --export-filename="icon-$size.png"
done
for variant in light dark; do
  inkscape "wordmark-$variant.svg" --export-type=png --export-dpi=192 --export-filename="wordmark-$variant.png"
done
magick icon-256.png -define icon:auto-resize=256,64,48,32,24,16 waymark.ico
inkscape social-preview.svg --export-type=png -w 1280 -h 640 --export-filename=social-preview.png
