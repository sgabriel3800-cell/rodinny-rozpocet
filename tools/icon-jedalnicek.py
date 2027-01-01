# Draws the Jedálniček icon: a bowl with three portions, two for adults and a small one. Run: python3 tools/icon-jedalnicek.py
from PIL import Image, ImageDraw
S = 1024
BEET, WHITE, MUSTARD, PINK = (138, 28, 79), (255, 255, 255), (245, 180, 0), (240, 176, 203)
im = Image.new('RGB', (S, S), BEET)
d = ImageDraw.Draw(im)
for (x, y, r, c) in ((400, 404, 138, PINK), (604, 372, 158, WHITE), (752, 462, 82, MUSTARD)):
    d.ellipse((x - r, y - r, x + r, y + r), fill=c)
d.rectangle((0, 520, S, S), fill=BEET)
d.pieslice((212, 256, 812, 840), 0, 180, fill=WHITE)
d.rounded_rectangle((180, 528, 844, 592), 32, fill=WHITE)
d.rounded_rectangle((392, 812, 632, 862), 25, fill=WHITE)
for size, name in ((512, 'icon-512.png'), (192, 'icon-192.png'), (180, 'apple-touch-icon.png')):
    im.resize((size, size), Image.LANCZOS).save('jedalnicek/icons/' + name, optimize=True)
print('icons written')
