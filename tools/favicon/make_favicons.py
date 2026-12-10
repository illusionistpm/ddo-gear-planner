"""Builds the browser-tab favicons from the chest art.

The art (site/src/favicon/web-app-manifest-512x512.png) is detailed enough
that a plain downscale turns to mush at tab sizes. This keeps the art and
changes only how it shrinks:

- a heavier dark outline, so the chest stands off light and dark tab bars;
- the wood grain softened before shrinking, so small sizes show planks and
  gold bands instead of speckle;
- a light sharpen after shrinking.

Writes favicon.ico (16, 32, 48) and favicon-padded-96x96.png, which is the
one Google shows, cropped to a circle: the chest is placed where its farthest
point is nearest the center, and sized to clear the circle's edge.

favicon-96x96.png is the in-app logo and the home-screen icons are shown
large; this script leaves them alone.

Usage, from the repo root (needs Pillow and numpy):

    python tools/favicon/make_favicons.py
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

FAVICON_DIR = Path(__file__).resolve().parents[2] / 'site' / 'src' / 'favicon'
SOURCE = FAVICON_DIR / 'web-app-manifest-512x512.png'
OUTLINE_COLOR = (0x19, 0x07, 0x01)  # the art's own outline brown

# Per size: outline thickness in output pixels, median-filter size for the
# grain (at 8x the output size), and unsharp-mask strength.
TAB_SIZES = {
    16: dict(outline=0.45, grain=9, sharpen=60),
    32: dict(outline=0.4, grain=5, sharpen=40),
    48: dict(outline=0.4, grain=5, sharpen=30),
}
# Google's circle: the chest's farthest point sits this fraction of the
# radius from the center.
CIRCLE_FILL = 0.975


def outlined(image: Image.Image, outline_px: int) -> Image.Image:
    alpha = image.getchannel('A')
    grown = alpha.point(lambda v: 255 if v > 40 else 0).filter(ImageFilter.MaxFilter(outline_px * 2 + 1))
    outline = Image.new('RGBA', image.size, OUTLINE_COLOR + (255,))
    outline.putalpha(grown)
    return Image.alpha_composite(outline, image)


def tab_icon(source: Image.Image, size: int, outline: float, grain: int, sharpen: int) -> Image.Image:
    work = size * 8
    image = source.resize((work, work), Image.LANCZOS)
    smoothed = image.convert('RGB').filter(ImageFilter.MedianFilter(grain)).convert('RGBA')
    smoothed.putalpha(image.getchannel('A'))
    small = outlined(smoothed, int(outline * 8)).resize((size, size), Image.LANCZOS)
    return small.filter(ImageFilter.UnsharpMask(radius=0.5, percent=sharpen, threshold=2))


def circle_icon(source: Image.Image, size: int) -> Image.Image:
    art = outlined(source, 4)
    chest = art.crop(art.getchannel('A').getbbox())
    width, height = chest.size
    ys, xs = np.nonzero(np.array(chest.getchannel('A')) > 32)
    xs, ys = xs + 0.5, ys + 0.5
    radius, cx, cy = min(
        (np.sqrt((xs - x) ** 2 + (ys - y) ** 2).max(), x, y)
        for x in np.arange(width * 0.4, width * 0.6, 2.0)
        for y in np.arange(height * 0.4, height * 0.6, 2.0)
    )
    scale = (size / 2 * CIRCLE_FILL) / radius
    resized = chest.resize((round(width * scale), round(height * scale)), Image.LANCZOS)
    icon = Image.new('RGBA', (size, size))
    icon.paste(resized, (round(size / 2 - cx * scale), round(size / 2 - cy * scale)), resized)
    return icon


def main() -> None:
    source = Image.open(SOURCE).convert('RGBA')
    icons = [tab_icon(source, size, **settings) for size, settings in TAB_SIZES.items()]
    largest = icons[-1]
    largest.save(FAVICON_DIR / 'favicon.ico', sizes=[icon.size for icon in icons], append_images=icons[:-1])
    circle_icon(source, 96).save(FAVICON_DIR / 'favicon-padded-96x96.png', optimize=True)


if __name__ == '__main__':
    main()
