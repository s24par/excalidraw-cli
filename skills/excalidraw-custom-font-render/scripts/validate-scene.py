#!/usr/bin/env python3
"""Static quality gate for authored Excalidraw scenes.

Usage:
    python3 scripts/validate-scene.py scene.excalidraw [--strict]

Errors (non-zero exit): negative dimensions, arrow endpoints outside the scene,
free text outside the scene. Warnings (non-zero only with --strict): arrow
endpoints not near any element, free text overlapping a small box.

Zone rectangles (large background containers) are excluded from overlap checks.
Element skeletons (no string id, or a tempId/label/start/end field) are skipped
and counted in the summary; the browser `check` gate covers their layout.
"""
import argparse
import json
import sys
from pathlib import Path

EPS = 1e-6
ENDPOINT_TOLERANCE = 14  # px; an arrow may stop just short of a box edge
SKELETON_FIELDS = ("tempId", "label", "start", "end")


def bbox(el):
    return (el["x"], el["y"], el["x"] + el["width"], el["y"] + el["height"])


def intersects(a, b, tolerance=0):
    return not (
        a[2] + tolerance < b[0]
        or b[2] + tolerance < a[0]
        or a[3] + tolerance < b[1]
        or b[3] + tolerance < a[1]
    )


def is_skeleton(el):
    # Mirrors the CLI's isSkeletonElement (src/layout/api.ts): no string id,
    # or a field only element skeletons have.
    return not isinstance(el.get("id"), str) or any(field in el for field in SKELETON_FIELDS)


def label_of(el):
    eid = el.get("id")
    return eid if isinstance(eid, str) else "<no id>"


def has_geometry(el):
    return all(isinstance(el.get(key), (int, float)) for key in ("x", "y", "width", "height"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scene", type=Path)
    parser.add_argument("--strict", action="store_true", help="treat warnings as failures")
    args = parser.parse_args()

    scene = json.loads(args.scene.read_text(encoding="utf-8"))
    elements = [e for e in scene.get("elements", []) if not e.get("isDeleted")]
    full = [e for e in elements if not is_skeleton(e)]
    skipped = len(elements) - len(full)
    errors, warnings = [], []

    for el in full:
        for key in ("x", "y", "width", "height"):
            value = el.get(key)
            if not isinstance(value, (int, float)) or value < -EPS:
                errors.append(f"{label_of(el)}: {key} must be a non-negative number (got {value!r})")

    content = [e for e in full if e.get("type") != "arrow"]
    if full and not content:
        errors.append("scene has no non-arrow elements")
        print("\n".join(errors))
        return 1

    # Skeleton shapes with geometry still anchor the canvas and arrow targets.
    anchors = [e for e in elements if has_geometry(e) and e.get("type") != "arrow"]
    if content and not anchors:
        errors.append("no element has complete geometry; cannot bound the scene")
        print("\n".join(errors))
        return 1

    canvas = None
    boxes = []
    if anchors:
        canvas = (
            min(e["x"] for e in anchors),
            min(e["y"] for e in anchors),
            max(e["x"] + e["width"] for e in anchors),
            max(e["y"] + e["height"] for e in anchors),
        )
        canvas_area = max(1.0, (canvas[2] - canvas[0]) * (canvas[3] - canvas[1]))
        boxes = [
            e for e in anchors
            if e.get("type") not in ("text", "image", "frame")
            and e["width"] * e["height"] < canvas_area * 0.15
        ]

    for el in full:
        kind = el.get("type")
        if kind == "arrow":
            points = el.get("points", [])
            if len(points) < 2:
                errors.append(f"{label_of(el)}: arrow needs at least two points")
                continue
            if not (isinstance(el.get("x"), (int, float)) and isinstance(el.get("y"), (int, float))):
                continue  # geometry error already recorded above
            try:
                endpoints = [
                    (el["x"] + points[0][0], el["y"] + points[0][1]),
                    (el["x"] + points[-1][0], el["y"] + points[-1][1]),
                ]
            except (TypeError, IndexError):
                errors.append(f"{label_of(el)}: malformed points")
                continue
            # Excalidraw allows negative point offsets as long as width/height are non-negative,
            # so do not fail on the offsets themselves; check where the endpoints land instead.
            if canvas is not None:
                for i, (px, py) in enumerate(endpoints):
                    if not (canvas[0] - 1 <= px <= canvas[2] + 1 and canvas[1] - 1 <= py <= canvas[3] + 1):
                        errors.append(f"{label_of(el)}: endpoint {i} ({px:.0f}, {py:.0f}) is outside scene bounds {canvas}")
                if not any(
                    intersects((x, y, x, y), bbox(box), ENDPOINT_TOLERANCE) for x, y in endpoints for box in boxes
                ):
                    warnings.append(f"{label_of(el)}: neither endpoint is near a box; check arrow direction/target")
        elif kind == "text" and not el.get("containerId"):
            if not has_geometry(el) or canvas is None:
                continue  # geometry error already recorded above
            tb = bbox(el)
            if not (
                canvas[0] - 1 <= tb[0] and tb[2] <= canvas[2] + 1
                and canvas[1] - 1 <= tb[1] and tb[3] <= canvas[3] + 1
            ):
                errors.append(f"{label_of(el)}: free text outside scene bounds {canvas}")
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
                        warnings.append(f"{label_of(el)}: free text overlaps box {label_of(box)}")
                        break

    for message in errors:
        print(f"ERROR {message}")
    for message in warnings:
        print(f"WARN  {message}")
    suffix = f" ({skipped} skeletons skipped)" if skipped else ""
    print(f"checked {len(full)} elements{suffix}; {len(errors)} errors, {len(warnings)} warnings")
    return 1 if errors or (warnings and args.strict) else 0


if __name__ == "__main__":
    sys.exit(main())
