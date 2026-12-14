"""Usage: python3 build-icon-font.py <fontawesome-webfont.ttf> <font-awesome.css> <lucide.ttf> <lucide codepoints.json> <out.woff2>

Builds pt-icons.woff2: Lucide (ISC) outlines placed on Font Awesome 4.7 codepoints
with FA's advance widths and vertical metrics, so every <i class="fa fa-*"> keeps its box."""
import json, re, sys
from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen

FA_TTF, FA_CSS, LU_TTF, LU_CP, OUT = sys.argv[1:6]
MAP = {
 'undo':'undo-2','times':'x','chevron-left':'chevron-left','chevron-right':'chevron-right','chevron-up':'chevron-up',
 'chevron-down':'chevron-down','refresh':'refresh-cw','random':'shuffle','plus':'plus','plug':'plug','upload':'upload',
 'times-circle':'circle-x','pencil':'pencil','folder-open-o':'folder-open','folder-o':'folder','fast-forward':'fast-forward',
 'caret-down':'chevron-down','caret-up':'chevron-up','caret-right':'chevron-right','caret-left':'chevron-left',
 'step-backward':'skip-back','step-forward':'skip-forward','play':'play','pause':'pause','level-up':'corner-right-up',
 'globe':'globe','folder-open':'folder-open','folder':'folder','copy':'copy','arrow-right':'arrow-right','arrow-left':'arrow-left',
 'arrow-up':'arrow-up','arrow-down':'arrow-down','trophy':'trophy','trash':'trash-2','comment-o':'message-square',
 'comment':'message-square','comments-o':'messages-square','comments':'messages-square','cog':'settings','gear':'settings',
 'clipboard':'clipboard','check':'check','archive':'archive','volume-up':'volume-2','volume-down':'volume-1','volume-off':'volume-x',
 'save':'save','power-off':'power','plus-circle':'circle-plus','minus-circle':'circle-minus','list-ol':'list-ordered','list':'list',
 'laptop':'laptop','cloud':'cloud','stop-circle':'circle-stop','star-o':'star','star':'star','question-circle':'circle-question-mark',
 'pencil-square-o':'square-pen','info-circle':'info','hourglass-start':'hourglass','home':'house','file-text-o':'file-text',
 'file-code-o':'file-code','eye':'eye','eye-slash':'eye-off','download':'download','caret-square-o-right':'square-chevron-right',
 'bars':'menu','ban':'ban','arrows-alt':'expand','user':'user','users':'users','search':'search','envelope':'mail','envelope-o':'mail',
 'exclamation-triangle':'triangle-alert','exclamation-circle':'circle-alert','check-circle':'circle-check','lock':'lock','unlock':'lock-open',
 'heart':'heart','heart-o':'heart','external-link':'external-link','sign-out':'log-out','sign-in':'log-in','bell':'bell','bell-o':'bell',
 'bell-slash':'bell-off','reply':'reply','share':'share','paper-plane':'send','link':'link','minus':'minus','angle-left':'chevron-left',
 'angle-right':'chevron-right','angle-up':'chevron-up','angle-down':'chevron-down','angle-double-left':'chevrons-left',
 'angle-double-right':'chevrons-right','camera':'camera','sort':'arrow-up-down','filter':'funnel','gamepad':'gamepad-2','clock-o':'clock',
 'calendar':'calendar','bullhorn':'megaphone','flag':'flag','tag':'tag','image':'image','music':'music','headphones':'headphones',
 'desktop':'monitor','mobile':'smartphone','sun-o':'sun','moon-o':'moon','key':'key','repeat':'repeat','history':'history','code':'code',
 'th':'grid-3x3','th-large':'layout-grid','columns':'columns-2','square-o':'square','circle-o':'circle','circle':'circle','dot-circle-o':'circle-dot',
 'check-square-o':'square-check','gavel':'gavel','shield':'shield','bolt':'zap','book':'book-open','bookmark':'bookmark','wrench':'wrench',
 'spinner':'loader','circle-o-notch':'loader-circle','refresh-cw':'refresh-cw','share-square-o':'share','expand':'maximize-2','compress':'minimize-2',
 'window-close':'x','close':'x','remove':'x','question':'circle-question-mark','info':'info','exclamation':'circle-alert','floppy-o':'save',
 'files-o':'copy','trash-o':'trash-2','edit':'square-pen','external-link-square':'external-link','handshake-o':'handshake','line-chart':'chart-line',
 'bar-chart':'chart-column','pie-chart':'chart-pie','video-camera':'video','microphone':'mic','microphone-slash':'mic-off','print':'printer',
 'smile-o':'smile', 'calculator':'calculator', 'car':'car', 'sticky-note':'sticky-note', 'bug':'bug', 'terminal':'terminal', 'gamepad':'gamepad-2', 'sticky-note-o':'sticky-note', 'cogs':'settings-2', 'sliders':'sliders-horizontal', 'paint-brush':'paintbrush', 'language':'languages', 'users-cog':'users','frown-o':'frown','meh-o':'meh','thumbs-up':'thumbs-up','thumbs-down':'thumbs-down','hashtag':'hash','at':'at-sign',
}
css = open(FA_CSS, encoding="utf-8").read()
facp = {}
for sels, code in re.findall(r'((?:\.fa-[a-z0-9-]+:before,?\s*)+)\{\s*content:\s*"\\(f[0-9a-f]+)"', css):
    for name in re.findall(r'\.fa-([a-z0-9-]+):before', sels):
        facp[name] = int(code, 16)
fa = TTFont(FA_TTF); facm = fa.getBestCmap()
lu = TTFont(LU_TTF); lucm = lu.getBestCmap(); lugs = lu.getGlyphSet()
lucp = json.load(open(LU_CP, encoding="utf-8"))
UPM, ASC, DESC = 1792, 1536, -256
S = 1600 / 1000.0  # lucide's 1000-unit box -> 1600 FA units (FA full-bleed icons are 1536)
CY = 640           # FA vertical icon centre
glyphs = {'.notdef': TTGlyphPen(None).glyph()}
adv = {'.notdef': (UPM, 0)}
cmap = {}
missing = []
for fname, lname in MAP.items():
    if fname not in facp or lname not in lucp:
        missing.append((fname, lname)); continue
    code = facp[fname]
    if code in cmap: continue
    faw = fa['hmtx'][facm[code]][0]
    gname = 'u%04X' % code
    pen = TTGlyphPen(None)
    dx = faw / 2 - 500 * S
    dy = CY - 500 * S
    lugs[lucm[lucp[lname]]].draw(TransformPen(pen, (S, 0, 0, S, dx, dy)))
    glyphs[gname] = pen.glyph()
    adv[gname] = (faw, 0)
    cmap[code] = gname
order = list(glyphs.keys())
fb = FontBuilder(UPM, isTTF=True)
fb.setupGlyphOrder(order)
fb.setupCharacterMap(cmap)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(adv)
fb.setupHorizontalHeader(ascent=ASC, descent=DESC)
fb.setupNameTable({'familyName': 'PT Icons', 'styleName': 'Regular',
    'copyright': 'Glyph outlines from Lucide (ISC, (c) Lucide Icons and Contributors; Feather-derived icons MIT, (c) Cole Bemis)'})
fb.setupOS2(sTypoAscender=ASC, sTypoDescender=DESC, usWinAscent=ASC, usWinDescent=-DESC)
fb.setupPost()
for g in glyphs.values():
    pass
fb.font['glyf'].recalcBBoxes = True
fb.font.flavor = 'woff2'
fb.save(OUT)
print('mapped', len(cmap), 'missing', missing)
