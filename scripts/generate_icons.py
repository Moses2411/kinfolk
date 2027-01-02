"""Generate the Kinfolk PWA icons (run once; PNGs are committed).

The icons are text-only: the "Kinfolk" wordmark in dark ink with the evergreen
"folk" accent, centred on a plain white background (no green tile, frame or
glow). Icons are rendered large and downsampled for clean edges.

    python scripts/generate_icons.py
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ICON_DIR = ROOT / "frontend" / "public" / "icons"
ICON_DIR.mkdir(parents=True, exist_ok=True)

WHITE = (255, 255, 255, 255)
INK = (0x10, 0x18, 0x28, 255)
ACCENT = (0x17, 0x7A, 0x55, 255)

_FONT_PATHS = [
    Path(r"C:\Windows\Fonts\segoeuib.ttf"),
    Path(r"C:\Windows\Fonts\arialbd.ttf"),
    Path("/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
    Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
]


def _font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in _FONT_PATHS:
        if path.exists():
            return ImageFont.truetype(str(path), size)
    try:
        return ImageFont.load_default(size)
    except TypeError:  # Pillow < 10.1
        return ImageFont.load_default()


def _wordmark(font_px: int) -> Image.Image:
    """Return a tightly cropped RGBA wordmark: dark 'Kin' + evergreen 'folk'."""
    font = _font(font_px)
    probe = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    tracking = -0.045 * font_px

    parts = [("Kin", INK), ("folk", ACCENT)]
    chars: list[tuple[str, tuple[int, int, int, int], float]] = []
    cursor = 0.0
    for text, color in parts:
        for ch in text:
            chars.append((ch, color, cursor))
            cursor += probe.textlength(ch, font=font) + tracking
    total_width = cursor - tracking

    # Measure the tight vertical bounds using a common baseline.
    box = probe.textbbox((0, 0), "Kinfolk", font=font, anchor="ls")
    top, bottom = box[1], box[3]
    pad = round(font_px * 0.1)
    width = max(1, round(total_width + pad * 2))
    height = max(1, round(bottom - top + pad * 2))

    layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    baseline = pad - top
    for ch, color, x in chars:
        draw.text((pad + x, baseline), ch, font=font, fill=color, anchor="ls")
    return layer


def draw_icon(size: int = 1024, safe: bool = False, supersample: int = 2) -> Image.Image:
    work = size * supersample
    image = Image.new("RGBA", (work, work), WHITE)

    width_ratio = 0.60 if safe else 0.72
    target_width = round(work * width_ratio)
    probe = _wordmark(round(target_width / 3.5))
    scale = target_width / probe.width
    wordmark = probe.resize(
        (target_width, max(1, round(probe.height * scale))),
        Image.LANCZOS,
    )
    x = (work - wordmark.width) // 2
    y = (work - wordmark.height) // 2
    image.alpha_composite(wordmark, (x, y))

    return image.resize((size, size), Image.LANCZOS)


def main() -> None:
    master = draw_icon(1024)
    master.resize((512, 512), Image.LANCZOS).save(ICON_DIR / "icon-512.png")
    master.resize((192, 192), Image.LANCZOS).save(ICON_DIR / "icon-192.png")
    # Apple touch icons must be opaque; white background keeps the wordmark crisp.
    draw_icon(180, supersample=4).convert("RGB").save(ICON_DIR / "apple-touch-icon.png")
    draw_icon(512, safe=True, supersample=4).save(ICON_DIR / "icon-maskable-512.png")
    print("Wrote icons to", ICON_DIR)


if __name__ == "__main__":
    main()
