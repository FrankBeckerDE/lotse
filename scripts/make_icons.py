import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
def icon(size, toolbar=False):
    S = 1024
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if not toolbar:
        d.rounded_rectangle([40, 40, S-40, S-40], radius=220, fill=(31, 78, 121, 255))
        ring = (255, 255, 255, 70); fg = (255, 255, 255, 255); acc = (242, 153, 74, 255)
    else:
        ring = (60, 60, 67, 120); fg = (60, 60, 67, 255); acc = (60, 60, 67, 255)
    c = S // 2
    d.ellipse([c-330, c-330, c+330, c+330], outline=ring, width=34)
    # Kompassnadel: Raute, obere Hälfte Akzent, untere weiß
    top, bot, w = c-300, c+300, 105
    d.polygon([(c, top), (c+w, c), (c-w, c)], fill=acc)
    d.polygon([(c, bot), (c+w, c), (c-w, c)], fill=fg)
    d.ellipse([c-38, c-38, c+38, c+38], fill=(31, 78, 121, 255) if not toolbar else (255,255,255,0))
    return im.resize((size, size), Image.LANCZOS)
for s in (48, 96, 128, 256, 512):
    icon(s).save(f"{out}/icon-{s}.png")
for s in (16, 32):
    icon(s, toolbar=True).save(f"{out}/toolbar-{s}.png")
