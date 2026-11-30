#!/usr/bin/env python3
"""Regenerate README banner SVGs. Requires Python 3, fonttools and DejaVu Sans.

Install the DejaVu fonts and fonttools (e.g. apt install fonts-dejavu-core
python3-fonttools); point --fonts to their directory if autodetection fails.
Run from any directory; paths resolve relative to the repository.
"""
import argparse
import base64
import re
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]


def outlines(font, text, x, y, size, fill, *, right=False):
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    scale = size / font["head"].unitsPerEm
    paths = []
    advance = 0
    ink_right = 0
    for letter in text:
        glyph = glyphs[cmap[ord(letter)]]
        pen = SVGPathPen(glyphs)
        glyph.draw(pen)
        if commands := pen.getCommands():
            paths.append(f'<path transform="translate({advance})" d="{commands}"/>')
        bounds = BoundsPen(glyphs)
        glyph.draw(bounds)
        if bounds.bounds:
            ink_right = max(ink_right, advance + bounds.bounds[2])
        advance += glyph.width
    if right:
        x -= ink_right * scale
    return (
        f'<g fill="{fill}" transform="translate({x:.2f} {y}) scale({scale:.8f} {-scale:.8f})">'
        + "".join(paths) + "</g>",
        advance * scale,
        x + ink_right * scale,
    )


def color(css, name):
    match = re.search(rf"--{name}\s*:\s*(#[0-9a-fA-F]{{6}})\s*(?:;|$)", css)
    if not match:
        raise ValueError(f"Missing hex theme token --{name}")
    return match[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fonts", type=Path, default=Path("/usr/share/fonts/truetype/dejavu"))
    args = parser.parse_args()
    regular = TTFont(args.fonts / "DejaVuSans.ttf")
    bold = TTFont(args.fonts / "DejaVuSans-Bold.ttf")
    css = (ROOT / "web/index.in.html").read_text(encoding="utf-8")
    themes = {
        "dark": re.search(r"(?m)^:root\s*\{([^}]+)\}", css)[1],
        "light": re.search(r":root\[data-theme=light\]\s*\{([^}]+)\}", css)[1],
    }
    mascot = base64.b64encode((ROOT / "web/kinoko-still.png").read_bytes()).decode("ascii")
    for theme, values in themes.items():
        bg, fg1, fg2, muted, edge, accent = [color(values, name) for name in
            ("bg", "wordmark-kinoko", "wordmark-studio", "muted", "edge", "gold-fill")]
        word1, width, _ = outlines(bold, "Kinoko", 340, 137, 100, fg1)
        word2, _, right = outlines(bold, "Studio", 340 + width + 31, 137, 100, fg2)
        subtitle, _, _ = outlines(regular, "Suspended Cymbal Roll Designer", right, 199, 36, muted, right=True)
        publisher, _, _ = outlines(regular, "Office A.H.O", right, 261, 30, muted, right=True)
        result = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="320" viewBox="0 0 1280 320" role="img" aria-labelledby="title description">
<title id="title">Kinoko Studio: Suspended Cymbal Roll Designer</title>
<desc id="description">Office A.H.O. A smiling mushroom mascot wearing a golden cymbal and holding two mallets.</desc>
<rect x="1" y="1" width="1278" height="318" rx="24" fill="{bg}" stroke="{edge}" stroke-width="2"/>
<defs><clipPath id="mascot-frame"><rect x="58" y="37" width="246" height="246" rx="27"/></clipPath></defs>
<image clip-path="url(#mascot-frame)" x="58" y="37" width="246" height="246" href="data:image/png;base64,{mascot}"/>
{word1}
{word2}
{subtitle}
<path d="M{right - 100:.2f} 221h100" stroke="{accent}" stroke-width="4" stroke-linecap="round"/>
{publisher}
</svg>
'''
        (ROOT / f"artwork/kinoko/readme-banner-{theme}.svg").write_text(result, encoding="utf-8")


if __name__ == "__main__":
    main()
