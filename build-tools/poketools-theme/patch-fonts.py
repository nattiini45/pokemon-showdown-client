"""Usage: python3 patch-fonts.py <dir with geist-variable.woff2> <output dir>

Copies the PokéTools woff2 face with OS/2 xAvgCharWidth and the head bbox width set so that, after the theme's size-adjust,
<input size=N> fields keep Verdana's intrinsic width. Family renamed to 'PT <name>'. OFL 1.1, no Reserved Font Name."""
import sys
from fontTools.ttLib import TTFont
VERDANA_AVG = 1041 / 2048  # Verdana.TTF OS/2 xAvgCharWidth / unitsPerEm
VERDANA_BBOX_W = (2963 - -102) / 2048  # Verdana.TTF head xMax - xMin; Chrome sizes <input size=N> from avg char width + this
for src, dst, name, sa in [
    ('geist-variable.woff2', 'pt-geist.woff2', 'PT Geist', 1.088),
]:
    f = TTFont(f'{sys.argv[1]}/{src}', recalcBBoxes=False)
    upm = f['head'].unitsPerEm
    f['OS/2'].xAvgCharWidth = round(VERDANA_AVG / sa * upm)
    f['head'].xMax = f['head'].xMin + round(VERDANA_BBOX_W / sa * upm)
    for rec in f['name'].names:
        if rec.nameID in (1, 4, 16):
            rec.string = name
    f.flavor = 'woff2'
    f.save(f'{sys.argv[2]}/{dst}')
    print(dst, f['OS/2'].xAvgCharWidth, f['head'].xMin, f['head'].xMax)
