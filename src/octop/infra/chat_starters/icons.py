"""Validate static SVG icons before storing them in shared configuration."""

from __future__ import annotations

import re
from xml.etree import ElementTree as ET

MAX_ICON_BYTES = 65536
_NS = "http://www.w3.org/2000/svg"
_ELEMENTS = frozenset(
    [
        "svg",
        "g",
        "path",
        "rect",
        "circle",
        "ellipse",
        "line",
        "polyline",
        "polygon",
        "defs",
        "linearGradient",
        "radialGradient",
        "stop",
        "clipPath",
        "mask",
        "title",
        "desc",
    ]
)
_ATTRIBUTES = frozenset(
    [
        "id",
        "viewBox",
        "width",
        "height",
        "x",
        "y",
        "x1",
        "y1",
        "x2",
        "y2",
        "cx",
        "cy",
        "r",
        "rx",
        "ry",
        "d",
        "points",
        "transform",
        "fill",
        "fill-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "stroke-dashoffset",
        "stroke-opacity",
        "opacity",
        "clip-path",
        "clip-rule",
        "mask",
        "maskUnits",
        "maskContentUnits",
        "gradientUnits",
        "gradientTransform",
        "offset",
        "stop-color",
        "stop-opacity",
        "spreadMethod",
        "fx",
        "fy",
        "fr",
        "preserveAspectRatio",
        "vector-effect",
        "color",
        "version",
    ]
)
_PAINT = frozenset(
    [
        "fill",
        "fill-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "stroke-dashoffset",
        "stroke-opacity",
        "opacity",
        "clip-path",
        "clip-rule",
        "mask",
        "stop-color",
        "stop-opacity",
        "color",
    ]
)


def validate_svg(value: str) -> str:
    """Accept a bounded, self-contained static subset; never inline arbitrary XML."""
    if not value:
        return ""
    if len(value.encode("utf-8")) > MAX_ICON_BYTES:
        raise ValueError("SVG exceeds 64 KiB")
    value = re.sub(r"^\ufeff?\s*<\?xml\s+[^?]*\?>", "", value)
    if re.search(r"<!|<\?", value):
        raise ValueError("SVG declarations are not supported")
    try:
        root = ET.fromstring(value)
    except ET.ParseError as exc:
        raise ValueError("Invalid SVG XML") from exc
    if root.tag not in ("svg", f"{{{_NS}}}svg"):
        raise ValueError("SVG root required")
    count = 0
    stack = [(root, 0)]
    while stack:
        node, depth = stack.pop()
        count += 1
        if count > 2000 or depth > 32:
            raise ValueError("SVG is too complex")
        tag = node.tag.removeprefix(f"{{{_NS}}}")
        if tag not in _ELEMENTS:
            raise ValueError("Only static SVG shapes and gradients are supported")
        node.tag = f"{{{_NS}}}{tag}"
        if "style" in node.attrib:
            for declaration in node.attrib.pop("style").split(";"):
                if not declaration.strip():
                    continue
                key, sep, val = declaration.partition(":")
                if not sep or key.strip() not in _PAINT:
                    raise ValueError("Unsupported SVG style")
                node.set(key.strip(), val.strip())
        for key, val in node.attrib.items():
            if key not in _ATTRIBUTES:
                raise ValueError("Unsupported SVG attribute")
            # No escaping, external references, CSS functions or entities. Only
            # local paint-server references and ordinary numeric/color values.
            if re.search(r"[\\<>@&]", val):
                raise ValueError("Unsafe SVG attribute")
            cleaned = re.sub(r"url\(#[A-Za-z_][\w.-]*\)", "", val)
            if re.search(r"url|https?:|data:|javascript:|expression", cleaned, re.I):
                raise ValueError("External SVG references are not supported")
        stack.extend((child, depth + 1) for child in node)
    return ET.tostring(root, encoding="unicode")
