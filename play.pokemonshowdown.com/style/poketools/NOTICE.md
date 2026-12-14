# PokéTools theme: notices

`theme.css` restyles this client in the PokéTools look (colours, fonts, UI icons). It is loaded by
`config/head-custom.html` and changes no layout. The files in this folder ship with the client.

| File | What it is | Source | Licence |
|---|---|---|---|
| `theme.css` | The theme stylesheet | PokéTools design tokens (Direction B, sunlit and moonlit) | AGPL-3.0, like the rest of this client |
| `pt-geist.woff2` | Geist variable font, renamed "PT Geist"; OS/2 average width and head bounding box adjusted by `build-tools/poketools-theme/patch-fonts.py`, outlines unchanged | [Geist](https://github.com/vercel/geist-font) by Vercel, in collaboration with basement.studio | SIL Open Font License 1.1, no Reserved Font Name; see `OFL-Geist.txt` |
| `pt-icons.woff2` | Icon font: Lucide 1.31.0 outlines placed on Font Awesome 4.7 codepoints with Font Awesome's advance widths, built by `build-tools/poketools-theme/build-icon-font.py`. Only numbers (codepoints, advance widths) come from Font Awesome; no Font Awesome outline is copied | [Lucide](https://lucide.dev) | ISC, plus MIT for the icons derived from Feather; see `LICENSE-Lucide.txt` |

Icons without a Lucide match keep the client's Font Awesome 4.7 glyph (`style/font/`, SIL OFL 1.1, CSS MIT).
