"""Native PDF text extraction into ordered, numbered paragraphs."""
import re
from collections import Counter

import fitz

HEADING = re.compile(r"^((\d+(\.\d+)*\.?)|([IVX]+\.)|([A-H]\.))\s+[A-Z]")


def _clean(lines: list[str]) -> str:
    out = ""
    for line in lines:
        line = line.strip()
        if out.endswith("-") and line[:1].islower():
            out = out[:-1] + line
        else:
            out = f"{out} {line}".strip()
    return re.sub(r"\s+", " ", out)


def _order(blocks: list[dict], width: float) -> list[dict]:
    """Reading order for one- and two-column pages: full-width blocks split the page into bands."""
    ordered, left, right = [], [], []
    for b in sorted(blocks, key=lambda b: (b["bbox"][1], b["bbox"][0])):
        x0, _, x1, _ = b["bbox"]
        if x1 - x0 > width * 0.6 or (x0 < width * 0.4 and x1 > width * 0.6):
            ordered += left + right + [b]
            left, right = [], []
        elif (x0 + x1) / 2 < width / 2:
            left.append(b)
        else:
            right.append(b)
    return ordered + left + right


def extract_page(page: fitz.Page) -> list[dict]:
    w, h = page.rect.width, page.rect.height
    raw = page.get_text("dict", flags=fitz.TEXTFLAGS_TEXT)["blocks"]
    sizes = Counter()
    for b in raw:
        for line in b.get("lines", []):
            for s in line["spans"]:
                sizes[round(s["size"])] += len(s["text"])
    body = sizes.most_common(1)[0][0] if sizes else 10

    tables = []
    try:
        for t in page.find_tables().tables:
            md = t.to_markdown().strip()
            if t.row_count > 1 and t.col_count > 1 and len(md) > 30:
                tables.append({"bbox": tuple(t.bbox), "text": md, "kind": "table"})
    except Exception:
        pass

    blocks = list(tables)
    for b in raw:
        if b.get("type") != 0:
            continue
        x0, y0, x1, y1 = b["bbox"]
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        if any(t["bbox"][0] <= cx <= t["bbox"][2] and t["bbox"][1] <= cy <= t["bbox"][3] for t in tables):
            continue
        text = _clean(["".join(s["text"] for s in ln["spans"]) for ln in b["lines"]])
        if len(text) < 3 or re.fullmatch(r"[\d\W]+", text):
            continue
        spans = [s for ln in b["lines"] for s in ln["spans"]]
        big = max(s["size"] for s in spans) > body * 1.15
        heading = len(text) < 120 and not text.endswith((".", ",", ";")) and (
            big or bool(HEADING.match(text)) or (text.isupper() and len(text) > 4))
        blocks.append({"bbox": b["bbox"], "text": text, "kind": "heading" if heading else "text"})

    for b in blocks:
        x0, y0, x1, y1 = b["bbox"]
        b["bbox"] = [round(max(0, x0 / w), 4), round(max(0, y0 / h), 4),
                     round(min(1, x1 / w), 4), round(min(1, y1 / h), 4)]
    return _order(blocks, 1.0)


def needs_ocr(page: fitz.Page) -> bool:
    text = page.get_text().strip()
    if len(text) < 60:
        return bool(page.get_images()) or len(text) == 0
    return text.count("\ufffd") / len(text) > 0.05
