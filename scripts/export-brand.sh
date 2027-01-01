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
# The copies that the web app and Home Assistant serve
web_dir="$brand_dir/../../packages/web/public"
home_assistant_dir="$brand_dir/../../home-assistant"
cp icon.svg icon-512.png "$web_dir/"
cp waymark.ico "$web_dir/favicon.ico"
inkscape icon.svg --export-type=png -w 192 -h 192 --export-filename="$web_dir/icon-192.png"
cp icon-128.png "$home_assistant_dir/icon.png"
inkscape wordmark-light.svg --export-type=png -h 100 --export-filename="$home_assistant_dir/logo.png"
inkscape social-preview.svg --export-type=png -w 1280 -h 640 --export-filename=social-preview.png
