#!/usr/bin/env python3
"""Convert a source TTF/OTF into WOFF2 for browser delivery.

Requires fontTools and brotli in the active Python environment:

    uv venv .venv && uv pip install fonttools brotli
    .venv/bin/python scripts/convert-font.py SOURCE.ttf OUTPUT.woff2

Prints the source/output sizes, hashes, family name, glyph count, and metrics
so the values can be copied into the per-font notice file next to the WOFF2.
"""
import argparse
import hashlib
from pathlib import Path

from fontTools.ttLib import TTFont


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()

    font = TTFont(args.source, recalcBBoxes=False, recalcTimestamp=False)
    family = font["name"].getDebugName(1)
    glyphs = len(font.getGlyphOrder())
    units = font["head"].unitsPerEm
    ascender = font["hhea"].ascender
    descender = font["hhea"].descender
    font.flavor = "woff2"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    font.save(args.output)
    font.close()

    check = TTFont(args.output)
    assert check["name"].getDebugName(1) == family
    assert len(check.getGlyphOrder()) == glyphs
    check.close()

    print(f"source  {args.source}  {args.source.stat().st_size} bytes  sha256 {sha256(args.source)}")
    print(f"output  {args.output}  {args.output.stat().st_size} bytes  sha256 {sha256(args.output)}")
    print(f"family  {family}  glyphs {glyphs}  unitsPerEm {units}  ascender {ascender}  descender {descender}")


if __name__ == "__main__":
    main()
