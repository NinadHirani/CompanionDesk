#!/usr/bin/env python3
"""Derive all platform artwork from the official build/icon.png (requires Pillow).

The adaptive/round glyph is extracted from the existing image rather than
redrawn. Adaptive icons have a solid brand-colour background and a separate
white glyph inside the Android safe zone. No product logo is reinvented.
Run from any directory: python3 scripts/sync_brand_assets.py [--check]
"""

import argparse
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw


ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android/app/src/main/res"
SOURCE = ROOT / "build/icon.png"
TEAL = (31, 95, 91)  # existing logo's tile, not an interface accent
BLUSH = (241, 230, 229)  # renderer/styles.css --bg (light)
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
SPLASH_DIMENSIONS = {
    "drawable": (480, 320),
    **{f"drawable-land-{key}": dims for key, dims in zip(
        DENSITIES, [(480, 320), (800, 480), (1280, 720), (1600, 960), (1920, 1280)]
    )},
    **{f"drawable-port-{key}": dims for key, dims in zip(
        DENSITIES, [(320, 480), (480, 800), (720, 1280), (960, 1600), (1280, 1920)]
    )},
}
RESAMPLE = Image.Resampling.LANCZOS


def png_bytes(image):
    with BytesIO() as buffer:
        image.save(buffer, format="PNG", optimize=True)
        return buffer.getvalue()


def centered(canvas, image):
    x = (canvas.width - image.width) // 2
    y = (canvas.height - image.height) // 2
    canvas.alpha_composite(image, (x, y))


def glyph_from(source):
    # The original white C-and-dot is drawn on an opaque flat teal tile.
    # Recover the anti-aliased white glyph alpha from its red channel,
    # excluding the tile's outside edge completely.
    red, _, _, alpha = source.split()
    coverage = red.point(lambda value: round(max(0, value - TEAL[0]) * 255 / (255 - TEAL[0])))
    coverage = ImageChops.multiply(coverage, alpha)
    # All actual glyph pixels lie within the original tile's interior.
    # This mask also rejects tiny resampling fringes around the outer tile.
    interior = Image.new("L", source.size, 0)
    radius = 332
    cx, cy = source.width // 2, source.height // 2
    ImageDraw.Draw(interior).ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=255)
    coverage = ImageChops.multiply(coverage, interior)
    # Preserve the exact geometry and optical centering of the source mark.
    glyph = Image.new("RGBA", source.size, (255, 255, 255, 0))
    glyph.putalpha(coverage)
    return glyph


def generated_assets():
    with Image.open(SOURCE) as image:
        source = image.convert("RGBA")
    if source.size != (1024, 1024) or source.getpixel((500, 500))[:3] != TEAL:
        raise ValueError("Official icon has changed; review the generator's brand colours and geometry.")
    glyph = glyph_from(source)
    tile = source.crop((100, 100, 924, 924))
    # The source file itself is copied byte-for-byte to the shared renderer.
    yield ROOT / "renderer/brand-icon.png", SOURCE.read_bytes()
    for bucket, scale in DENSITIES.items():
        legacy_size = round(48 * scale)
        foreground_size = round(108 * scale)
        mipmap = RES / f"mipmap-{bucket}"
        yield mipmap / "ic_launcher.png", png_bytes(source.resize((legacy_size, legacy_size), RESAMPLE))
        # Masked adaptive launcher foreground: source glyph scales to about
        # 60dp within the 66dp Android safe area, on a 108dp canvas.
        foreground = Image.new("RGBA", (foreground_size, foreground_size))
        glyph_size = round(94 * scale)
        centered(foreground, glyph.resize((glyph_size, glyph_size), RESAMPLE))
        yield mipmap / "ic_launcher_foreground.png", png_bytes(foreground)
        # Pre-26 circular launcher: same source glyph, circular teal backing.
        supersample = 4
        render_size = legacy_size * supersample
        circular = Image.new("RGBA", (render_size, render_size))
        m = round(0.08 * render_size)
        ImageDraw.Draw(circular).ellipse((m, m, render_size - m - 1, render_size - m - 1), fill=TEAL + (255,))
        mark_size = round(render_size * 0.91)
        centered(circular, glyph.resize((mark_size, mark_size), RESAMPLE))
        yield mipmap / "ic_launcher_round.png", png_bytes(circular.resize((legacy_size, legacy_size), RESAMPLE))
    for bucket, (width, height) in SPLASH_DIMENSIONS.items():
        canvas = Image.new("RGBA", (width, height), BLUSH + (255,))
        size = round(min(width, height) * 0.34)
        centered(canvas, tile.resize((size, size), RESAMPLE))
        yield RES / bucket / "splash.png", png_bytes(canvas.convert("RGB"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify generated artwork; do not write files.")
    arguments = parser.parse_args()
    differences = []
    count = 0
    for out, contents in generated_assets():
        count += 1
        if arguments.check:
            if not out.exists() or out.read_bytes() != contents:
                differences.append(str(out.relative_to(ROOT)))
        else:
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(contents)
    if differences:
        parser.exit(1, "Brand assets differ: " + ", ".join(differences) + "\n")
    print(f"{'Verified' if arguments.check else 'Generated'} {count} brand assets.")


if __name__ == "__main__":
    main()
