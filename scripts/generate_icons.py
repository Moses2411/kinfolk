"""Generate the KinFolk PWA icons (run once; PNGs are committed).

    python scripts/generate_icons.py
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ICON_DIR = ROOT / "frontend" / "public" / "icons"
ICON_DIR.mkdir(parents=True, exist_ok=True)

INK = (36, 28, 22, 255)
CREAM = (247, 240, 227, 255)
GOLD = (201, 163, 99, 255)
TERRACOTTA = (155, 79, 47, 255)


def _font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "C:/Windows/Fonts/georgia.ttf",
        "C:/Windows/Fonts/times.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                continue
    return ImageFont.load_default()


def draw_icon(size: int = 1024, safe: bool = False) -> Image.Image:
    image = Image.new("RGBA", (size, size), INK)
    draw = ImageDraw.Draw(image)

    # Inner hairline frame.
    inset = int(size * 0.055)
    draw.rounded_rectangle(
        (inset, inset, size - inset, size - inset),
        radius=int(size * 0.06),
        outline=(92, 73, 55, 255),
        width=max(2, int(size * 0.0035)),
    )

    scale = 0.74 if safe else 1.0
    cx = size / 2
    base_y = size * 0.735

    def pt(x: float, y: float) -> tuple[float, float]:
        # Coordinates are authored on a 1024 grid around the centre.
        return (cx + (x - 512) * scale, size / 2 + (y - 512) * scale)

    # Ground line.
    draw.arc(
        [pt(268, 700)[0], pt(268, 700)[1], pt(756, 820)[0], pt(756, 820)[1]],
        start=200,
        end=340,
        fill=GOLD,
        width=max(2, int(size * 0.006)),
    )

    # Trunk + branches, drawn as clean geometric strokes.
    trunk = [pt(512, base_y), pt(512, 528)[0:2]]
    draw.line([pt(512, 650), pt(512, 500)], fill=CREAM, width=max(4, int(size * 0.014)))
    draw.line([pt(512, 576), pt(412, 478)], fill=CREAM, width=max(4, int(size * 0.012)))
    draw.line([pt(512, 576), pt(612, 478)], fill=CREAM, width=max(4, int(size * 0.012)))
    draw.line([pt(512, 530), pt(512, 420)], fill=CREAM, width=max(4, int(size * 0.012)))

    # Canopy: overlapping discs, cream and gold.
    def disc(x: float, y: float, r: float, fill: tuple[int, int, int, int]) -> None:
        draw.ellipse(
            [pt(x - r, y - r)[0], pt(x - r, y - r)[1], pt(x + r, y + r)[0], pt(x + r, y + r)[1]],
            fill=fill,
        )

    disc(408, 448, 92, (238, 226, 207, 255))
    disc(616, 448, 92, (238, 226, 207, 255))
    disc(512, 386, 118, CREAM)
    disc(512, 470, 74, (247, 240, 227, 255))
    disc(432, 380, 18, GOLD)
    disc(590, 408, 12, TERRACOTTA)
    disc(500, 330, 9, GOLD)

    # Small serif monogram beneath the tree.
    font = _font(int(size * 0.082))
    label = "M C F"
    bbox = draw.textbbox((0, 0), label, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    draw.text(
        (cx - tw / 2, size * 0.845 - th / 2),
        label,
        font=font,
        fill=(201, 163, 99, 230),
    )
    return image


def main() -> None:
    master = draw_icon(1024)
    master.resize((512, 512), Image.LANCZOS).save(ICON_DIR / "icon-512.png")
    master.resize((192, 192), Image.LANCZOS).save(ICON_DIR / "icon-192.png")
    master.resize((180, 180), Image.LANCZOS).save(ICON_DIR / "apple-touch-icon.png")
    draw_icon(1024, safe=True).resize((512, 512), Image.LANCZOS).save(
        ICON_DIR / "icon-maskable-512.png"
    )
    print("Wrote icons to", ICON_DIR)


if __name__ == "__main__":
    main()
