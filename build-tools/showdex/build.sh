#!/usr/bin/env bash
# Builds Showdex (https://github.com/doshidak/showdex, AGPL-3.0) in its standalone mode
# from a pinned release and installs it to play.pokemonshowdown.com/showdex.
# Usage: build-tools/showdex/build.sh [--force]
set -euo pipefail

SHOWDEX_TAG="v1.4.2"
SHOWDEX_COMMIT="165abdb05ad08c5b286f71e21cc1907852efd76f"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$ROOT/play.pokemonshowdown.com/showdex"
SRC="$ROOT/caches/showdex"

if [[ "${1:-}" != "--force" && -f "$OUT/main.js" && -f "$OUT/SOURCE.txt" ]] \
	&& grep -q "$SHOWDEX_COMMIT" "$OUT/SOURCE.txt" \
	&& grep -q "$(sha256sum "$HERE/format-fallback.patch" | cut -d' ' -f1)" "$OUT/SOURCE.txt"; then
	echo "Showdex $SHOWDEX_TAG already built in $OUT"
	exit 0
fi

rm -rf "$SRC"
git clone --quiet --depth 1 --branch "$SHOWDEX_TAG" https://github.com/doshidak/showdex.git "$SRC"
if [[ "$(git -C "$SRC" rev-parse HEAD)" != "$SHOWDEX_COMMIT" ]]; then
	echo "Showdex $SHOWDEX_TAG does not point at $SHOWDEX_COMMIT" >&2
	exit 1
fi
git -C "$SRC" apply "$HERE/format-fallback.patch"

(
	cd "$SRC"
	corepack enable >/dev/null 2>&1 || true
	pnpm install --frozen-lockfile
	STANDALONE_RESOURCE_PROTOCOL= STANDALONE_RESOURCE_PREFIX=showdex pnpm build:standalone:fast
)

rm -rf "$OUT"
mkdir -p "$OUT"
cp -R "$SRC/dist/standalone/." "$OUT/"
rm -f "$OUT"/*.map
sed -i "s|//# sourceMappingURL=[^ ]*\.map||" "$OUT"/*.js
cp "$SRC/LICENSE" "$OUT/LICENSE"
cat > "$OUT/SOURCE.txt" <<SRCEOF
Showdex - https://github.com/doshidak/showdex
License: GNU AGPL-3.0 (see LICENSE in this folder)
Release: $SHOWDEX_TAG ($SHOWDEX_COMMIT)
Local changes: build-tools/showdex/format-fallback.patch in the client repository
Patch sha256: $(sha256sum "$HERE/format-fallback.patch" | cut -d' ' -f1)
SRCEOF
echo "Showdex $SHOWDEX_TAG installed to $OUT"
