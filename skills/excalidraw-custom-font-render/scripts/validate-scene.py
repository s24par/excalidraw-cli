#!/usr/bin/env python3
"""Static quality gate for authored Excalidraw scenes.

Usage:
    python3 scripts/validate-scene.py scene.excalidraw [--strict]

Errors (non-zero exit): negative dimensions, arrow endpoints outside the scene,
free text outside the scene. Warnings (non-zero only with --strict): arrow
endpoints not near any element, free text overlapping a small box.

Zone rectangles (large background containers) are excluded from overlap checks.
"""
import argparse
import json
import sys
from pathlib import Path

EPS = 1e-6
ENDPOINT_TOLERANCE = 14  # px; an arrow may stop just short of a box edge


def bbox(el):
    return (el["x"], el["y"], el["x"] + el["width"], el["y"] + el["height"])


def intersects(a, b, tolerance=0):
    return not (
        a[2] + tolerance < b[0]
        or b[2] + tolerance < a[0]
        or a[3] + tolerance < b[1]
        or b[3] + tolerance < a[1]
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scene", type=Path)
    parser.add_argument("--strict", action="store_true", help="treat warnings as failures")
    args = parser.parse_args()

    scene = json.loads(args.scene.read_text(encoding="utf-8"))
    elements = [e for e in scene.get("elements", []) if not e.get("isDeleted")]
    errors, warnings = [], []

    for el in elements:
        for key in ("x", "y", "width", "height"):
            value = el.get(key)
            if not isinstance(value, (int, float)) or value < -EPS:
                errors.append(f"{el.get('id', '?')}: {key} must be a non-negative number (got {value!r})")

    content = [e for e in elements if e.get("type") != "arrow"]
    if not content:
        errors.append("scene has no non-arrow elements")
        print("\n".join(errors))
        return 1
    canvas = (
        min(e["x"] for e in content),
        min(e["y"] for e in content),
        max(e["x"] + e["width"] for e in content),
        max(e["y"] + e["height"] for e in content),
    )
    canvas_area = max(1.0, (canvas[2] - canvas[0]) * (canvas[3] - canvas[1]))
    boxes = [
        e for e in content
        if e.get("type") not in ("text", "image", "frame")
        and e["width"] * e["height"] < canvas_area * 0.15
    ]

    for el in elements:
        kind = el.get("type")
        if kind == "arrow":
            points = el.get("points", [])
            if len(points) < 2:
                errors.append(f"{el['id']}: arrow needs at least two points")
                continue
            # Excalidraw allows negative point offsets as long as width/height are non-negative,
            # so do not fail on the offsets themselves; check where the endpoints land instead.
            endpoints = [
                (el["x"] + points[0][0], el["y"] + points[0][1]),
                (el["x"] + points[-1][0], el["y"] + points[-1][1]),
            ]
            for i, (px, py) in enumerate(endpoints):
                if not (canvas[0] - 1 <= px <= canvas[2] + 1 and canvas[1] - 1 <= py <= canvas[3] + 1):
                    errors.append(f"{el['id']}: endpoint {i} ({px:.0f}, {py:.0f}) is outside scene bounds {canvas}")
            if not any(
                intersects((x, y, x, y), bbox(box), ENDPOINT_TOLERANCE) for x, y in endpoints for box in boxes
            ):
                warnings.append(f"{el['id']}: neither endpoint is near a box; check arrow direction/target")
        elif kind == "text" and not el.get("containerId"):
            tb = bbox(el)
            if not (
                canvas[0] - 1 <= tb[0] and tb[2] <= canvas[2] + 1
                and canvas[1] - 1 <= tb[1] and tb[3] <= canvas[3] + 1
            ):
                errors.append(f"{el['id']}: free text outside scene bounds {canvas}")
            # A tall label fully inside a box is box content, not an overlapping arrow label.
            box_content = any(
                el["height"] >= 40
                and bbox(box)[0] - 1 <= tb[0] and tb[2] <= bbox(box)[2] + 1
                and bbox(box)[1] - 1 <= tb[1] and tb[3] <= bbox(box)[3] + 1
                for box in boxes
            )
            if not box_content:
                for box in boxes:
                    if intersects(tb, bbox(box)):
                        warnings.append(f"{el['id']}: free text overlaps box {box['id']}")
                        break

    for message in errors:
        print(f"ERROR {message}")
    for message in warnings:
        print(f"WARN  {message}")
    print(f"checked {len(elements)} elements; {len(errors)} errors, {len(warnings)} warnings")
    return 1 if errors or (warnings and args.strict) else 0


if __name__ == "__main__":
    sys.exit(main())
