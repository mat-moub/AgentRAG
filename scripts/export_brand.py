"""Exports every Terrier Hub brand asset from the mascot masters in design/mascot.

The masters are the transparent PNG files generated from design/terrier-hub-icon-preview.png, the reference
app icon: head.png is the brand mark, the others are the illustrations of the interface. Each export trims the
master, places it on the brand tile or keeps it transparent, and writes the size the interface needs. Run it
again after replacing a master, and never edit an exported file by hand.

Requires Python 3.9+ and Pillow: py -m pip install pillow, then py scripts/export_brand.py.
"""
import math
from pathlib import Path
import shutil

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
MASTERS = ROOT / 'design' / 'mascot'
WEB = ROOT / 'web' / 'public'
API = ROOT / 'src' / 'AgentRag.Api' / 'wwwroot'
API_EMAIL = ROOT / 'src' / 'AgentRag.Api' / 'Email' / 'Assets'
PLUGIN_ICONS = [ROOT / 'plugins/agentrag/assets/icon.png', ROOT / 'plugins/claude-code/agentrag/assets/icon.png']

# Primary terracotta of the design system (web/src/index.css): the colour of the app icon tile.
PRIMARY = (0xB8, 0x4B, 0x16, 255)
# The soft terracotta glow behind the mark, like the .mascot disc of web/src/index.css: (radius, opacity) stops of
# the primary, from the centre to the edge. A little stronger than the disc, since the head covers most of it.
GLOW_STOPS = [(0.0, 0.30), (0.6, 0.28), (0.92, 0.08), (1.0, 0.0)]
# The favicon needs a stronger glow to set the face apart on light, grey and dark browser tabs alike.
FAVICON_GLOW_STOPS = [(0.0, 0.50), (0.6, 0.45), (0.92, 0.15), (1.0, 0.0)]

# The favicon variant served by the app: 'plain', 'glow', 'disc' or 'tile' (see main).
FAVICON = 'glow'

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


def glow(head: Image.Image, size: int, fill: float, stops: list = GLOW_STOPS) -> Image.Image:
    """The head on a soft terracotta glow that fades out, like the disc behind the illustrations."""
    def opacity(radius: float) -> float:
        for (start, low), (end, high) in zip(stops, stops[1:]):
            if radius <= end:
                return low + (high - low) * (radius - start) / (end - start)
        return 0.0
    # radial_gradient is 256 px wide and reaches 255 in its corners: the edge of the disc, 128 px from the centre,
    # is at 255 / sqrt(2).
    distance = Image.radial_gradient('L').resize((size, size), Image.BICUBIC)
    alpha = distance.point(lambda value: round(255 * opacity(min(value * math.sqrt(2) / 255, 1.0))))
    background = Image.new('RGBA', (size, size), PRIMARY)
    background.putalpha(alpha)
    background.alpha_composite(fit(head, size, fill))
    return background


def disc(head: Image.Image, size: int, fill: float) -> Image.Image:
    """The head on a round disc of the primary terracotta."""
    scale = 4  # Draws the disc at four times the size, then scales down, for a smooth edge.
    background = Image.new('RGBA', (size * scale, size * scale))
    ImageDraw.Draw(background).ellipse((0, 0, size * scale - 1, size * scale - 1), fill=PRIMARY)
    background = background.resize((size, size), Image.LANCZOS)
    background.alpha_composite(fit(head, size, fill))
    return background


def save_png(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, optimize=True)


def export_email_mascot() -> None:
    """Terrier for the sign-in e-mails, shown at 200 CSS pixels. Mail clients read PNG, not WebP; the ivory coat
    needs the terracotta glow to stand out from a white message. The API embeds it in each message."""
    save_png(glow(load('hero'), 400, 0.86), API_EMAIL / 'terrier.png')


def main() -> None:
    head = load('head')

    # The mark of the interface, shown at 36 to 64 CSS pixels: light enough to repeat across the pages.
    save_png(glow(head, 192, 0.8), WEB / 'brand/mark.png')

    # The app icon: MCP server, plugins, README, web manifest, and the iOS home screen.
    save_png(tile(head, 512, 0.22, 0.78), WEB / 'brand/icon.png')
    save_png(tile(head, 180, 0, 0.76).convert('RGB'), WEB / 'apple-touch-icon.png')

    # favicon.ico at 16, 32 and 48 px, from the face without its collar, which stays readable at that size. Every
    # variant is exported to brand/favicons for user tests; FAVICON picks the one served as favicon.ico and
    # favicon-32.png. To switch, change FAVICON and run the script again.
    face = head.crop((0, 0, head.width, round(head.height * 0.8)))
    variants = {
        'plain': lambda size: fit(face, size, 1),  # the dog alone, on a transparent background
        'glow': lambda size: glow(face, size, 0.86, FAVICON_GLOW_STOPS),  # on a soft terracotta glow
        'disc': lambda size: disc(face, size, 0.88),  # on a round primary disc
        'tile': lambda size: tile(face, size, 0.22, 0.96),  # on the rounded tile of the app icon
    }
    for name, draw in variants.items():
        icons = {size: draw(size) for size in (16, 32, 48)}
        folder = WEB / 'brand/favicons'
        folder.mkdir(parents=True, exist_ok=True)
        icons[48].save(folder / f'{name}.ico', sizes=[(16, 16), (32, 32), (48, 48)], append_images=[icons[16], icons[32]])
        save_png(icons[32], folder / f'{name}-32.png')
    shutil.copyfile(WEB / f'brand/favicons/{FAVICON}.ico', WEB / 'favicon.ico')
    shutil.copyfile(WEB / f'brand/favicons/{FAVICON}-32.png', WEB / 'favicon-32.png')

    # Illustrations, as WebP with transparency.
    for name, width in ILLUSTRATIONS.items():
        image = load(name)
        size = width * 2
        scale = size / max(image.size)
        image = image.resize((round(image.width * scale), round(image.height * scale)), Image.LANCZOS)
        target = WEB / f'images/mascot/{name}.webp'
        target.parent.mkdir(parents=True, exist_ok=True)
        image.save(target, quality=86, method=6)

    export_email_mascot()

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
