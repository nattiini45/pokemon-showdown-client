# PokéTools theme: font and icon builds

The theme itself is `play.pokemonshowdown.com/style/poketools/theme.css`, loaded through `config/head-custom.html`
(`build-tools/update` splices that file into `index.html` and cachebusts its links). These scripts rebuild the two
binary assets next to it. Both need Python 3 with `fonttools` and `brotli`.

## Rules the theme keeps

- No rule sets a width, height, margin, padding, position offset, display, border width or font size. Colours,
  backgrounds, border colours, radii, shadows, outlines, font family and pseudo-element plates only.
- `PT Geist` is scaled (`size-adjust`, regular and bold faces separately) to Verdana's average advance width and
  carries Verdana's ascent and descent, so text runs and line boxes keep the stock size.
- Every selector starts with `:root:where(:not([data-plc-look="classic"]:not(.plc-embed)))`: `:root` outranks the
  stock `.dark ...` rules without `!important`, and the `:where()` part adds no specificity but switches the rule off
  when the player picks Options → Appearance → Look → Classic Showdown. The inline script in `config/head-custom.html`
  sets that attribute from the stored pref (`plclook` in `showdown_prefs`) before the stylesheet, so Classic never
  paints the theme. The replay player that PokéTools match pages frame (`replay.html?embed=1`, `:root.plc-embed`)
  always keeps the theme: the script leaves Classic unset there and the gate skips `.plc-embed`. Only rules that set
  nothing but `--pt-*` tokens may skip the gate; `test/poketools-look.test.js` checks it.
- Showdex (`.showdex-module`) keeps its own look.
- Sprites, type icons, item icons, HP bars and the battle scene are untouched.

## `pt-geist.woff2`

```sh
python3 build-tools/poketools-theme/patch-fonts.py <dir containing geist-variable.woff2> play.pokemonshowdown.com/style/poketools
```

The input is the Geist variable woff2 that PokéTools ships (`src/app/fonts/geist-variable.woff2`). The script
renames the family to "PT Geist" and sets OS/2 `xAvgCharWidth` and the head bounding box width so that an
`<input size=N>` keeps the width Verdana gives it (browsers size those fields from these two values, not from CSS).

## `pt-icons.woff2`

```sh
npm pack lucide-static@1.31.0 && tar xzf lucide-static-1.31.0.tgz
python3 build-tools/poketools-theme/build-icon-font.py \
  play.pokemonshowdown.com/style/font/fontawesome-webfont.ttf play.pokemonshowdown.com/style/font-awesome.css \
  package/font/lucide.ttf package/font/codepoints.json play.pokemonshowdown.com/style/poketools/pt-icons.woff2
```

The map at the top of the script pairs Font Awesome names with Lucide names (170 pairs resolve). Each Lucide outline
is placed on the Font Awesome codepoint with Font Awesome's advance width and vertical metrics, so every
`<i class="fa fa-*">` keeps its box. Unmapped icons fall back to Font Awesome.

Both scripts are deterministic apart from the font's modification timestamp.
