#!/usr/bin/env bash
# Installs Showdown+ (https://github.com/JxstMichie/PokemonShowdownPlus, PolyForm Noncommercial 1.0.0)
# from a pinned release into play.pokemonshowdown.com/showdownplus as a separate module.
# The upstream files are copied unmodified; page-loader.js (in this folder, same licence)
# replaces the extension's content script and background redirects. No HD render is
# bundled: the renders stay in the author's repositories and load at runtime.
# Usage: build-tools/showdownplus/build.sh [--force]
set -euo pipefail

SDP_TAG="v1.4"
SDP_COMMIT="fbea51b"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$ROOT/play.pokemonshowdown.com/showdownplus"
SRC="$ROOT/caches/showdownplus"
LOADER_SUM="$(sha256sum "$HERE/page-loader.js" | cut -d' ' -f1)"

if [[ "${1:-}" != "--force" && -f "$OUT/SOURCE.txt" ]] && grep -q "$SDP_COMMIT" "$OUT/SOURCE.txt" && grep -q "$LOADER_SUM" "$OUT/SOURCE.txt"; then
	echo "Showdown+ $SDP_TAG already installed in $OUT"
	exit 0
fi

rm -rf "$SRC"
git clone --quiet --depth 1 --branch "$SDP_TAG" https://github.com/JxstMichie/PokemonShowdownPlus.git "$SRC"
FULL="$(git -C "$SRC" rev-parse HEAD)"
if [[ "$FULL" != "$SDP_COMMIT"* ]]; then
	echo "Showdown+ $SDP_TAG does not point at $SDP_COMMIT" >&2
	exit 1
fi

rm -rf "$OUT"
mkdir -p "$OUT/ui/assets" "$OUT/fx" "$OUT/bg" "$OUT/bg_overlay"
for f in config.js patch.js page.js tera-bake.js tera.js debug.js ui/component.js ui/ability.js ui/panels.js ui/panels.css ui/data.json ui/settings.html ui/settings.js; do
	cp "$SRC/source/$f" "$OUT/$f"
done
for f in doubles.json move.json sprites.txt render_metadata.json; do cp "$SRC/data/$f" "$OUT/$f"; done
cp "$SRC/assets/icon.png" "$OUT/icon.png"
cp "$SRC"/assets/ui/* "$OUT/ui/assets/"
cp -R "$SRC/assets/fx/." "$OUT/fx/"
cp "$SRC"/assets/bg/*.png "$OUT/bg/"
cp "$SRC"/assets/bg_overlay/*.png "$OUT/bg_overlay/"
cp "$HERE/page-loader.js" "$OUT/page-loader.js"
cp "$SRC/LICENSE" "$OUT/LICENSE"
cp "$HERE/PORTING.md" "$OUT/PORTING.md"
cat > "$OUT/SOURCE.txt" <<SRCEOF
Showdown+ by JxstMichie - https://github.com/JxstMichie/PokemonShowdownPlus
License: PolyForm Noncommercial 1.0.0 (see LICENSE in this folder). Noncommercial use only.
The upstream LICENSE (copied verbatim) carries no separate "Required Notice:" line.
HD renders by Nathan Michael (Nuri) are not included here; they load at runtime from
https://github.com/JxstMichie/PokemonHD_Gen1 .. PokemonHD_Gen9 and are not covered by any licence of ours.
Release: $SDP_TAG ($FULL), upstream files unmodified
Local changes: page-loader.js (replaces the browser-extension loader), see PORTING.md
page-loader.js sha256: $LOADER_SUM
SRCEOF
echo "Showdown+ $SDP_TAG installed to $OUT"
