"""Draw the app icon (rounded violet-blue tile with a 3x3 key grid) as PNG and ICO."""
from pathlib import Path
from PIL import Image, ImageDraw

here = Path(__file__).resolve().parent
S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
# diagonal gradient
grad = Image.new("RGBA", (S, S))
px = grad.load()
a, b = (139, 108, 255), (79, 141, 255)
for y in range(S):
    for x in range(S):
        t = (x + y) / (2 * S)
        px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3)) + (255,)
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle((40, 40, S - 40, S - 40), radius=230, fill=255)
img.paste(grad, (0, 0), mask)
d = ImageDraw.Draw(img)
cell, gap = 170, 62
start = (S - (3 * cell + 2 * gap)) // 2
for r in range(3):
    for c in range(3):
        x0, y0 = start + c * (cell + gap), start + r * (cell + gap)
        alpha = 120 if (r, c) == (0, 2) else 245
        d.rounded_rectangle((x0, y0, x0 + cell, y0 + cell), radius=46, fill=(255, 255, 255, alpha))
img.resize((512, 512), Image.LANCZOS).save(here / "icon.png")
img.resize((256, 256), Image.LANCZOS).save(here.parent / "electron" / "icon.png")
img.save(here / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("icons written")
