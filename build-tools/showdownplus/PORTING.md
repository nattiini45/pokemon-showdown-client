# Showdown+ in the PokéTools Showdown client

Showdown+ (https://github.com/JxstMichie/PokemonShowdownPlus) by JxstMichie is a Firefox
extension. Here it runs inside the client page instead, so players install nothing.

- Licence: PolyForm Noncommercial 1.0.0 (`LICENSE`, copied verbatim from upstream).
  Noncommercial use only. It stays a separate module in `/showdownplus/` with its own
  `<script>` tag and is never compiled into the AGPL client bundles.
- HD renders (JxstMichie/PokemonHD_Gen1..9, by Nathan Michael (Nuri)) are not bundled or
  rehosted. They load at runtime from raw.githubusercontent.com, as in the extension.
- Pinned upstream: tag v1.4, commit fbea51b. Install: `build-tools/showdownplus/build.sh`.

## Files

| File | Status | Why |
|---|---|---|
| config.js, patch.js, page.js, tera-bake.js, tera.js, debug.js | unmodified | |
| ui/component.js, ui/ability.js, ui/panels.js, ui/panels.css, ui/data.json | unmodified | |
| ui/settings.html, ui/settings.js | unmodified | Already falls back to `localStorage["phd"]` when no extension API exists, which is the store page-loader.js reads. The custom-domain and local-source cards hide themselves. |
| data files (sprites.txt, render_metadata.json, doubles.json, move.json), fx/, bg/, bg_overlay/, ui/assets/ | unmodified | Same layout as upstream scripts/build.py. |
| source/loader.js | replaced by page-loader.js | Content-script loader used `browser.runtime` / `browser.storage`. page-loader.js runs in the page, reads files relative to its own URL and keeps settings in localStorage. |
| source/background.js | replaced by page-loader.js | `webRequest` redirects become a wrapper on `Dex.getSpriteData`: an `/sprites/ani*/<name>.gif` URL becomes the HD render URL with the original path kept in the fragment (`<render>#/sprites/ani/<name>.gif`) so page.js still recognises it. Stadium and terrain redirects become CSS overrides. The placement-patch fetch (`phd-stale`) runs in the page. |
| source/manifest.json, scripts/ | not used | |

## Behaviour differences from the extension

- One random stadium per page load instead of per request.
- The Showdown+ Settings button opens `/showdownplus/ui/settings.html` in a new tab.
- Custom domains and the local render source do not apply (no extension permissions).
- Off switches: `Config.showdownPlus` (server, no rebuild) and the footer "Turn off" link
  (`localStorage.showdownplus = "off"`, per browser).

## Rebasing onto a new upstream release

Bump `SDP_TAG`/`SDP_COMMIT` in build.sh, then diff upstream `source/loader.js` and
`source/background.js` between the two tags and port the changes into page-loader.js.
