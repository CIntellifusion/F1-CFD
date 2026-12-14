"""Rendering constants shared by the Ahmed V4 diagnostic plots."""
from functools import lru_cache
from PIL import ImageFont

STATIONS = (80, 200, 500)
DARK, WHITE, SOFT, CYAN = '#09101c', '#f2f6fc', '#b8c8dc', '#79ece3'
RULE, TICK, AMBER = '#2c4053', '#8ca3bf', '#ffc171'

@lru_cache(None)
def font(size, bold=False, latin=False):
    options = []
    if latin:
        options = [('/System/Library/Fonts/Avenir Next.ttc', 0 if bold else 5),
                   ('DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf', 0)]
    options.extend([('/System/Library/Fonts/Hiragino Sans GB.ttc', 2 if bold else 0),
                    ('/usr/share/fonts/opentype/noto/NotoSansCJK-' +
                     ('Bold' if bold else 'Regular')+'.ttc', 2),
                    ('msyhbd.ttc' if bold else 'msyh.ttc', 0)])
    for name, index in options:
        try:
            return ImageFont.truetype(name, size, index=index)
        except OSError:
            pass
    raise OSError('Install a Chinese font such as Noto Sans CJK')
