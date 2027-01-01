"""python scripts/art/subset-fonts.py output/NotoSansSC.ttf  (fonttools + brotli)
Source: https://github.com/google/fonts/tree/main/ofl/notosanssc, OFL 1.1
"""
import json
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

root = Path(__file__).resolve().parents[2]
assets = root / 'public/assets'
locales = ''.join(json.dumps(json.loads(f.read_text('utf-8')), ensure_ascii=False)
                  for f in sorted((root / 'public/locales').glob('*.json')))
text = ''.join(sorted(set(re.findall('[一-鿿]', locales))))
titles = '高速判官开始驾驶今日挑战我的车库返回选择车型出库上路离开继续暂停设置画质声音操作模式回放事故记录通缉成功失败结算再来一次排行榜战绩分享'

for name, weight, chars in [('Body', 550, text), ('Display', 900, titles)]:
    font = TTFont(sys.argv[1], recalcTimestamp=False)
    options = subset.Options()
    options.hinting = False
    options.layout_features = []
    sub = subset.Subsetter(options)
    sub.populate(text=chars)
    sub.subset(font)
    instantiateVariableFont(font, {'wght': weight}, inplace=True)
    if name == 'Display':
        glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
        paths = []
        for i, char in enumerate('高速判官'):
            pen = SVGPathPen(glyphs)
            glyphs[cmap[ord(char)]].draw(pen)
            paths.append(f'<path transform="translate({i*1020} 0)" d="{pen.getCommands()}"/>')
        brand = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4410 1000">'
                 '<g transform="translate(88 862) skewX(-11) scale(1 -1)" fill="#f8fbff">'
                 + ''.join(paths) + '</g><path d="M4250 40h130l-180 920h-130z" fill="#f5d94e"/></svg>')
        (assets / 'wordmark.svg').write_text(brand, encoding='utf-8')
    font.flavor = 'woff2'
    target = assets / f'fonts/JudgeSC-{name}.woff2'
    font.save(target)
    print(name, len(chars), target.stat().st_size)
