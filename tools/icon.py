# Draws the app icon (blue tile, white metro line, amber "today" station). Run: python3 tools/icon.py
from PIL import Image, ImageDraw
S = 1024
BLUE, WHITE, AMBER = (10, 92, 255), (255, 255, 255), (255, 180, 0)
im = Image.new('RGB', (S, S), BLUE)
d = ImageDraw.Draw(im)
pts = [(200, 700), (420, 700), (604, 516), (824, 516)]
d.line(pts, fill=WHITE, width=96, joint='curve')
for x, y in (pts[0], pts[-1]):
    d.ellipse((x - 86, y - 86, x + 86, y + 86), fill=WHITE)
    d.ellipse((x - 42, y - 42, x + 42, y + 42), fill=BLUE)
cx, cy = 512, 608
d.ellipse((cx - 110, cy - 110, cx + 110, cy + 110), fill=WHITE)
d.ellipse((cx - 74, cy - 74, cx + 74, cy + 74), fill=AMBER)
for size, name in ((512, 'icon-512.png'), (192, 'icon-192.png'), (180, 'apple-touch-icon.png')):
    im.resize((size, size), Image.LANCZOS).save('icons/' + name, optimize=True)
print('icons written')
