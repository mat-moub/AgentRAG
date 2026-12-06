"""Exports every Terrier Hub brand asset from the mascot masters in design/mascot.

The masters are the transparent PNG files generated from design/terrier-hub-icon-preview.png, the reference
app icon: head.png is the brand mark, the others are the illustrations of the interface. Each export trims the
master, places it on the brand tile or keeps it transparent, and writes the size the interface needs. Run it
again after replacing a master, and never edit an exported file by hand.

Requires Python 3.9+ and Pillow: py -m pip install pillow, then py scripts/export_brand.py.
"""
from pathlib import Path
import shutil

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
MASTERS = ROOT / 'design' / 'mascot'
WEB = ROOT / 'web' / 'public'
API = ROOT / 'src' / 'AgentRag.Api' / 'wwwroot'
PLUGIN_ICONS = [ROOT / 'plugins/agentrag/assets/icon.png', ROOT / 'plugins/claude-code/agentrag/assets/icon.png']

# Primary terracotta of the design system (web/src/index.css): the colour of the app icon tile.
PRIMARY = (0xB8, 0x4B, 0x16, 255)
# The ivory canvas, and the light terracotta behind the mark: a quarter of the primary over the canvas.
CANVAS = (0xF8, 0xF7, 0xF4)
LIGHT_PRIMARY = tuple(round(CANVAS[i] * 0.76 + PRIMARY[i] * 0.24) for i in range(3)) + (255,)

# Illustrations of the interface, with the CSS width they are shown at; they are exported at twice that width.
ILLUSTRATIONS = {'hero': 320, 'dig': 240, 'read': 240, 'connect': 240, 'sniff': 240}


def load(name: str) -> Image.Image:
    """Opens a master, clears the faint haze the generator leaves around the drawing, and trims it."""
    image = Image.open(MASTERS / f'{name}.png').convert('RGBA')
    alpha = image.getchannel('A').point(lambda value: 0 if value < 24 else value)
    image.putalpha(alpha)
    return image.crop(alpha.getbbox())


def fit(image: Image.Image, size: int, fill: float) -> Image.Image:
    """Centres the image in a transparent square, its longer side taking `fill` of the square."""
    scale = size * fill / max(image.size)
    resized = image.resize((max(1, round(image.width * scale)), max(1, round(image.height * scale))), Image.LANCZOS)
    square = Image.new('RGBA', (size, size))
    square.alpha_composite(resized, ((size - resized.width) // 2, (size - resized.height) // 2))
    return square


def tile(head: Image.Image, size: int, radius: float, fill: float) -> Image.Image:
    """The app icon: the head on the terracotta tile; radius 0 gives a full square (iOS rounds it itself)."""
    scale = 4  # Draws the rounded corners at four times the size, then scales down, for smooth edges.
    background = Image.new('RGBA', (size * scale, size * scale))
    ImageDraw.Draw(background).rounded_rectangle((0, 0, size * scale - 1, size * scale - 1), round(size * scale * radius),
                                                 fill=PRIMARY)
    background = background.resize((size, size), Image.LANCZOS)
    background.alpha_composite(fit(head, size, fill))
    return background


def disc(head: Image.Image, size: int, fill: float, color: tuple = LIGHT_PRIMARY) -> Image.Image:
    """The head on a round disc: light terracotta for the mark, which sets its ivory ears apart, primary for the favicon."""
    scale = 4  # Draws the disc at four times the size, then scales down, for a smooth edge.
    background = Image.new('RGBA', (size * scale, size * scale))
    ImageDraw.Draw(background).ellipse((0, 0, size * scale - 1, size * scale - 1), fill=color)
    background = background.resize((size, size), Image.LANCZOS)
    background.alpha_composite(fit(head, size, fill))
    return background


def save_png(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, optimize=True)


def main() -> None:
    head = load('head')

    # The mark of the interface, shown at 36 to 64 CSS pixels: light enough to repeat across the pages.
    save_png(disc(head, 192, 0.84), WEB / 'brand/mark.png')

    # The app icon: MCP server, plugins, README, web manifest, and the iOS home screen.
    save_png(tile(head, 512, 0.22, 0.78), WEB / 'brand/icon.png')
    save_png(tile(head, 180, 0, 0.76).convert('RGB'), WEB / 'apple-touch-icon.png')

    # favicon.ico at 16, 32 and 48 px: round like the mark, on the primary terracotta; the face without its collar
    # fills the disc, so that it stays readable.
    face = head.crop((0, 0, head.width, round(head.height * 0.8)))
    favicons = {size: disc(face, size, 0.88, PRIMARY) for size in (16, 32, 48)}
    favicons[48].save(WEB / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)], append_images=[favicons[16], favicons[32]])
    save_png(favicons[32], WEB / 'favicon-32.png')

    # Illustrations, as WebP with transparency.
    for name, width in ILLUSTRATIONS.items():
        image = load(name)
        size = width * 2
        scale = size / max(image.size)
        image = image.resize((round(image.width * scale), round(image.height * scale)), Image.LANCZOS)
        target = WEB / f'images/mascot/{name}.webp'
        target.parent.mkdir(parents=True, exist_ok=True)
        image.save(target, quality=86, method=6)

    # The API serves its own copies for the Razor pages and the MCP server icon; the plugins ship the app icon.
    for relative in ['brand/mark.png', 'brand/icon.png', 'favicon.ico', 'favicon-32.png',
                     'apple-touch-icon.png', 'images/mascot/connect.webp', 'images/mascot/hero.webp']:
        (API / relative).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(WEB / relative, API / relative)
    for icon in PLUGIN_ICONS:
        shutil.copyfile(WEB / 'brand/icon.png', icon)
    print('Brand assets exported from design/mascot.')


if __name__ == '__main__':
    main()
