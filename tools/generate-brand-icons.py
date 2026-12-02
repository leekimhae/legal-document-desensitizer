"""Render the rounded rectangles of brand-logo.svg offline with Pillow."""

from pathlib import Path
from xml.etree import ElementTree

from PIL import Image, ImageColor, ImageDraw


ASSETS = Path(__file__).resolve().parents[1] / "desktop" / "assets"
SVG = "{http://www.w3.org/2000/svg}"
SIZES = (16, 32, 48, 64, 128, 256)


def gradient_layer(spec, size, scale):
    # For a 45-degree gradient all pixels on x+y=constant share one color.
    x1, y1, x2, y2 = (float(spec.attrib[k]) for k in ("x1", "y1", "x2", "y2"))
    stops = spec.findall(SVG + "stop")
    if x2 - x1 != y2 - y1 or x2 <= x1 or [s.get("offset") for s in stops] != ["0%", "100%"]:
        raise ValueError("Expected a two-stop diagonal brand gradient")
    start, end = (ImageColor.getrgb(s.attrib["stop-color"]) for s in stops)
    layer = Image.new("RGBA", (size, size))
    draw = ImageDraw.Draw(layer)
    for diagonal in range(size * 2 - 1):
        fraction = ((diagonal + 1) / scale - x1 - y1) / (x2 - x1 + y2 - y1)
        t = min(1, max(0, fraction))
        rgb = tuple(round(lo + t * (hi - lo)) for lo, hi in zip(start, end))
        draw.line([(0, diagonal), (diagonal, 0)], fill=rgb + (255,))
    return layer


def solid_color(fill):
    if fill.startswith("rgba("):
        r, g, b, alpha = fill[5:-1].split(",")
        return int(r), int(g), int(b), round(float(alpha) * 255)
    return ImageColor.getcolor(fill, "RGBA")


def render_logo():
    svg = ElementTree.parse(ASSETS / "brand-logo.svg").getroot()
    _, _, width, height = map(int, svg.attrib["viewBox"].split())
    if width != height:
        raise ValueError("Expected square brand viewBox")
    size = 512 * 4
    scale = size / width
    image = Image.new("RGBA", (size, size))
    for rect in svg.findall(SVG + "rect"):
        x, y, w, h, radius = (float(rect.attrib[key]) * scale for key in ("x", "y", "width", "height", "rx"))
        box = (x, y, x + w - 1, y + h - 1)
        fill = rect.attrib["fill"]
        if fill.startswith("url(#"):
            spec = svg.find(f".//{SVG}linearGradient[@id='{fill[5:-1]}']")
            if spec is None:
                raise ValueError(f"Unknown gradient {fill}")
            layer = gradient_layer(spec, size, scale)
            mask = Image.new("L", image.size)
            ImageDraw.Draw(mask).rounded_rectangle(box, radius, fill=255)
            layer.putalpha(mask)
        else:
            layer = Image.new("RGBA", image.size)
            ImageDraw.Draw(layer).rounded_rectangle(box, radius, fill=solid_color(fill))
        image.alpha_composite(layer)
    return image


if __name__ == "__main__":
    logo = render_logo()
    png = logo.resize((512, 512), Image.Resampling.LANCZOS)
    png.save(ASSETS / "app-icon.png", format="PNG")
    frames = [logo.resize((n, n), Image.Resampling.LANCZOS) for n in SIZES]
    frames[-1].save(ASSETS / "app-icon.ico", format="ICO", bitmap_format="png",
                    sizes=[frame.size for frame in frames], append_images=frames[:-1])
