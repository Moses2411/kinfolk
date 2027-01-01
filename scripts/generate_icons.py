"""Generate the Kinfolk PWA icons (run once; PNGs are committed).

The icons are text-only: the two-tone “Kinfolk” wordmark (upright cream “Kin”
and italic gold “folk”) centred on the evergreen tile. Icons are rendered large
and downsampled for clean edges.

    python scripts/generate_icons.py
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ICON_DIR = ROOT / "frontend" / "public" / "icons"
ICON_DIR.mkdir(parents=True, exist_ok=True)

EVERGREEN_LIGHT = (0x1E, 0x5A, 0x45)
EVERGREEN_DARK = (0x10, 0x39, 0x2C)
GOLD_WORD = (0xF2, 0xD9, 0x9D)
CREAM_WORD = (0xFB, 0xF6, 0xEA)
GOLD_FRAME = (0xE7, 0xC6, 0x80)

# Georgia is the fallback family used by the SVG favicon; DejaVu keeps the
# script usable on Linux machines that do not ship Georgia.
_FONT_PATHS = {
    "regular": [
        Path(r"C:\Windows\Fonts\georgia.ttf"),
        Path("/System/Library/Fonts/Supplemental/Georgia.ttf"),
        Path("/usr/share/fonts/truetype/msttcorefonts/Georgia.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"),
    ],
    "italic": [
        Path(r"C:\Windows\Fonts\georgiai.ttf"),
        Path("/System/Library/Fonts/Supplemental/Georgia Italic.ttf"),
        Path("/usr/share/fonts/truetype/msttcorefonts/Georgia_Italic.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf"),
    ],
}


def _rgba(color: tuple[int, int, int], alpha: float = 1.0) -> tuple[int, int, int, int]:
    return (color[0], color[1], color[2], round(255 * alpha))


def _font(style: str, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in _FONT_PATHS[style]:
        if path.exists():
            return ImageFont.truetype(str(path), size)
    try:
        return ImageFont.load_default(size)
    except TypeError:  # Pillow < 10.1
        return ImageFont.load_default()


def _gradient(size: int) -> Image.Image:
    """Diagonal evergreen gradient."""
    small = Image.new("RGB", (64, 64))
    pixels = small.load()
    for y in range(64):
        for x in range(64):
            t = (x + y) / 126
            pixels[x, y] = tuple(
                round(light + (dark - light) * t)
                for light, dark in zip(EVERGREEN_LIGHT, EVERGREEN_DARK)
            )
    return small.resize((size, size), Image.BICUBIC).convert("RGBA")


def _radial_glow(size: int) -> Image.Image:
    """Soft gold glow centred in a square, alpha 0.30 at centre fading to 0."""
    small = 96
    alpha = Image.new("L", (small, small), 0)
    pixels = alpha.load()
    half = (small - 1) / 2
    for y in range(small):
        for x in range(small):
            distance = ((x - half) ** 2 + (y - half) ** 2) ** 0.5 / half
            value = max(0.0, 1.0 - distance) * 0.30
            pixels[x, y] = round(255 * value)
    alpha = alpha.resize((size, size), Image.BICUBIC)
    layer = Image.new("RGBA", (size, size), _rgba(GOLD_FRAME, 0.0))
    layer.putalpha(alpha)
    return layer


def _rounded_mask(size: int, radius: float) -> Image.Image:
    scale = 4  # draw the mask large and downsample for smooth corners
    mask = Image.new("L", (size * scale, size * scale), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, size * scale - 1, size * scale - 1),
        radius=radius * scale,
        fill=255,
    )
    return mask.resize((size, size), Image.LANCZOS)


def _wordmark(font_px: int) -> Image.Image:
    """Return a tightly cropped RGBA wordmark: “Kin” upright, “folk” italic."""
    probe = 200
    probe_regular = _font("regular", probe)
    probe_italic = _font("italic", probe)
    probe_draw = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    probe_kern = probe * -0.015
    probe_width = (
        probe_draw.textlength("Kin", font=probe_regular)
        + probe_draw.textlength("folk", font=probe_italic)
        + probe_kern
    )
    font_size = round(font_px * probe / probe_width)
    regular = _font("regular", font_size)
    italic = _font("italic", font_size)
    kern = font_size * -0.015

    scratch = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    kin_width = scratch.textlength("Kin", font=regular)
    kin_box = scratch.textbbox((0, 0), "Kin", font=regular, anchor="ls")
    folk_box = scratch.textbbox((kin_width + kern, 0), "folk", font=italic, anchor="ls")
    left = min(kin_box[0], folk_box[0])
    top = min(kin_box[1], folk_box[1])
    right = max(kin_box[2], folk_box[2])
    bottom = max(kin_box[3], folk_box[3])

    layer = Image.new("RGBA", (round(right - left), round(bottom - top)), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    baseline = -top
    draw.text((-left, baseline), "Kin", font=regular, fill=_rgba(CREAM_WORD), anchor="ls")
    draw.text(
        (kin_width + kern - left, baseline),
        "folk",
        font=italic,
        fill=_rgba(GOLD_WORD),
        anchor="ls",
    )
    return layer


def draw_icon(size: int = 1024, safe: bool = False, supersample: int = 2) -> Image.Image:
    work = size * supersample
    image = _gradient(work)

    # Soft glow behind the wordmark (slightly higher than centre, matching the tile feel).
    glow_size = round(work * 0.78)
    glow = _radial_glow(glow_size)
    image.alpha_composite(glow, (round((work - glow_size) / 2), round((work - glow_size) * 0.42)))

    # Inner hairline frame (regular icons only; maskable icons stay full-bleed).
    if not safe:
        frame = Image.new("RGBA", (work, work), (0, 0, 0, 0))
        draw = ImageDraw.Draw(frame)
        inset = work * 1.25 / 64
        draw.rounded_rectangle(
            (inset, inset, work - inset, work - inset),
            radius=work * 15.75 / 64,
            outline=_rgba(GOLD_FRAME, 0.38),
            width=max(2, round(work * 1.2 / 64)),
        )
        image.alpha_composite(frame)

    # Text-only identity: keep the wordmark generous on regular icons and
    # comfortably inside the maskable safe zone.
    width_ratio = 0.64 if safe else 0.74
    target_width = round(work * width_ratio)
    probe = _wordmark(round(target_width / 3.24))
    # Scale the tightly cropped wordmark to the exact target width.
    scale = target_width / probe.width
    wordmark = probe.resize(
        (target_width, max(1, round(probe.height * scale))),
        Image.LANCZOS,
    )
    x = (work - wordmark.width) // 2
    y = (work - wordmark.height) // 2
    image.alpha_composite(wordmark, (x, y))

    # Round the outer corners for regular icons; maskable icons are full-bleed.
    if not safe:
        mask = _rounded_mask(work, work * 17 / 64)
        rounded = Image.new("RGBA", (work, work), (0, 0, 0, 0))
        rounded.paste(image, (0, 0), mask)
        image = rounded

    return image.resize((size, size), Image.LANCZOS)


def main() -> None:
    master = draw_icon(1024)
    master.resize((512, 512), Image.LANCZOS).save(ICON_DIR / "icon-512.png")
    master.resize((192, 192), Image.LANCZOS).save(ICON_DIR / "icon-192.png")
    # Apple touch icons must be opaque; composite onto evergreen instead of rounded transparency.
    apple_mark = draw_icon(180, supersample=4)
    apple = Image.new("RGB", (180, 180), EVERGREEN_DARK)
    apple.paste(apple_mark, (0, 0), apple_mark)
    apple.save(ICON_DIR / "apple-touch-icon.png")
    draw_icon(512, safe=True, supersample=4).save(ICON_DIR / "icon-maskable-512.png")
    print("Wrote icons to", ICON_DIR)


if __name__ == "__main__":
    main()
