"""Sarvam Document AI (Sarvam Vision) parse jobs: submit, poll, fetch structured blocks."""
import time

import fitz

from .client import SarvamError, request

BATCH = 10
SKIP = {"header", "footer", "page_number"}


def _job(pdf_bytes: bytes, language: str) -> dict:
    job = request("POST", "/doc-ai/v1/job/parse", files={"file": ("pages.pdf", pdf_bytes, "application/pdf")},
                  data={"language": language, "output_format": "md"}).json()["job_id"]
    deadline = time.time() + 300
    while time.time() < deadline:
        status = request("GET", f"/doc-ai/v1/job/{job}/status").json()["status"]
        if status in ("completed", "partially_completed"):
            return request("GET", f"/doc-ai/v1/job/{job}/results").json()
        if status in ("failed", "rejected"):
            raise SarvamError(f"Document AI job {status}")
        time.sleep(3)
    raise SarvamError("Document AI job timed out")


def parse_pages(pdf: fitz.Document, page_numbers: list[int], language: str = "en-IN") -> dict[int, list[dict]]:
    out: dict[int, list[dict]] = {}
    for i in range(0, len(page_numbers), BATCH):
        group = page_numbers[i:i + BATCH]
        subset = fitz.open()
        for n in group:
            subset.insert_pdf(pdf, from_page=n - 1, to_page=n - 1)
        for document in _job(subset.tobytes(), language)["documents"]:
            for page in document["pages"]:
                blocks = []
                for b in sorted(page["blocks"], key=lambda b: b.get("reading_order", 0)):
                    text, tag = (b.get("text") or "").strip(), b.get("layout_tag", "")
                    if not text or tag in SKIP:
                        continue
                    kind = ("table" if "table" in tag else
                            "heading" if tag in ("headline", "section_title", "title", "heading") else "text")
                    if kind != "table":
                        text = " ".join(text.split())
                    blocks.append({"text": text, "kind": kind, "bbox": b.get("bbox_norm")})
                out[group[page["page_num"] - 1]] = blocks
    return out
