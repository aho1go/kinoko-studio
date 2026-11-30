#!/usr/bin/env python3
"""Make pages/share-card.png, the 1200x630 image for link previews (OGP, #125).

The card reuses the README banner's outlined lettering (no font is needed) and the approved
mascot still. It carries no official Office A.H.O logo, so the same card serves the release
and the beta (ASSET-LICENSES.md). Rendering needs rsvg-convert (librsvg); the PNG is committed,
so CI does not run this script. Rerun it only when the banner or the mascot changes:

  python3 tools/make-share-card.py            # writes pages/share-card.png
  python3 tools/make-share-card.py --svg x.svg  # also keep the composed SVG
"""
import argparse
import base64
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "artwork/kinoko"
WIDTH, HEIGHT = 1200, 630
BG, EDGE = "#f4f3ef", "#dcd8cf"
# The banner's lettering spans x 340..1124 and y 61..265; it is moved and scaled as one block.
TEXT_SCALE, TEXT_RIGHT, MASCOT = 0.74, 1112, (88, 130, 370)


def lettering(banner):
    """The lettering groups and the accent rule of the README banner, in banner coordinates."""
    parts = re.findall(r'<g fill="#[0-9a-f]{6}" transform="[^"]+">.*?</g>|<path d="M[0-9.]+ 221h100"[^>]*/>', banner, re.S)
    if len(parts) != 5:
        raise SystemExit(f"expected 5 lettering parts in the banner, found {len(parts)}")
    return "\n".join(parts)


def compose():
    banner = (ART / "readme-banner-light.svg").read_text(encoding="utf-8")
    mascot = base64.b64encode((ART / "Kinoko-Studio-FIX.png").read_bytes()).decode("ascii")
    x, y, size = MASCOT
    radius = round(size * 27 / 246)
    s = TEXT_SCALE
    tx = TEXT_RIGHT - 1124 * s
    ty = y + size / 2 - (61 + 265) / 2 * s
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">
<rect width="{WIDTH}" height="{HEIGHT}" fill="{BG}"/>
<rect x="24" y="24" width="{WIDTH - 48}" height="{HEIGHT - 48}" rx="28" fill="none" stroke="{EDGE}" stroke-width="2"/>
<defs><clipPath id="mascot-frame"><rect x="{x}" y="{y}" width="{size}" height="{size}" rx="{radius}"/></clipPath></defs>
<image clip-path="url(#mascot-frame)" x="{x}" y="{y}" width="{size}" height="{size}" href="data:image/png;base64,{mascot}"/>
<g transform="translate({tx:.2f} {ty:.2f}) scale({s})">
{lettering(banner)}
</g>
</svg>
"""


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--output", type=Path, default=ROOT / "pages/share-card.png")
    ap.add_argument("--svg", type=Path, help="also write the composed SVG here")
    args = ap.parse_args()
    if not shutil.which("rsvg-convert"):
        raise SystemExit("rsvg-convert (librsvg) is required")
    svg = compose()
    if args.svg:
        args.svg.write_text(svg, encoding="utf-8")
    with tempfile.TemporaryDirectory() as t:
        src = Path(t) / "card.svg"
        src.write_text(svg, encoding="utf-8")
        subprocess.run(["rsvg-convert", "--width", str(WIDTH), "--height", str(HEIGHT),
                        "--output", str(args.output), str(src)], check=True)
    print(args.output)


if __name__ == "__main__":
    main()
