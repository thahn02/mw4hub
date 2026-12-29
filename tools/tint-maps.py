#!/usr/bin/env python3
"""Make the slate map images the site shows from the originals in art/maps (needs Pillow).
   python3 tools/tint-maps.py
Writes src/images/maps/<slug>-map.webp (2048, loaded when someone zooms in), <slug>-map-900.webp (everything else)
and src/images/thumbs/<slug>.webp (side menu). To add a map, put the original in art/maps/<slug>-map.webp first."""
import glob, os
from PIL import Image, ImageOps
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
for f in sorted(glob.glob(R + '/art/maps/*-map.webp')):
    slug = os.path.basename(f)[:-9]
    a = Image.open(f).convert('RGB')
    g = ImageOps.autocontrast(ImageOps.grayscale(a), cutoff=1)
    t = ImageOps.colorize(g, (14, 19, 26), (190, 210, 228), (52, 68, 84))
    t.save(f'{R}/src/images/maps/{slug}-map.webp', quality=66, method=6)
    t.resize((900, 900), Image.LANCZOS).save(f'{R}/src/images/maps/{slug}-map-900.webp', quality=62, method=6)
    h = f'{R}/src/images/maps/{slug}-hero.webp'
    if os.path.exists(h):
        Image.open(h).convert('RGB').resize((144, 81), Image.LANCZOS).save(f'{R}/src/images/thumbs/{slug}.webp', quality=70, method=6)
    print(slug, [os.path.getsize(f'{R}/src/images/maps/{slug}-map{x}.webp') // 1024 for x in ('', '-900')], 'KB')
