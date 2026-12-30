"""Background document pipeline: extract -> OCR where needed -> embed."""
import logging
import threading

import fitz
from sqlalchemy import delete, select

from ..core import config
from ..core.db import SessionLocal
from ..models.models import Document, Paragraph
from .extraction import extract_page, needs_ocr
from .sarvam import embeddings, ocr

log = logging.getLogger("folio")


def start(doc_id: int, force_ocr_pages: list[int] | None = None) -> None:
    threading.Thread(target=_run, args=(doc_id, force_ocr_pages), daemon=True).start()


def index_document(doc_id: int) -> None:
    with SessionLocal() as db:
        doc = db.get(Document, doc_id)
        if not doc:  # deleted before indexing began
            return
        rows = db.scalars(select(Paragraph).where(Paragraph.document_id == doc_id, Paragraph.embedding.is_(None))).all()
        try:
            for i in range(0, len(rows), 32):
                batch = rows[i:i + 32]
                vecs = embeddings.embed_documents([(f"{doc.title} - {p.section}", p.text) for p in batch])
                for p, v in zip(batch, vecs):
                    p.embedding = v
                db.commit()
            doc.indexed = True
            doc.status_detail = doc.status_detail.split(" | Search index")[0]
        except Exception as e:
            db.rollback()
            doc = db.get(Document, doc_id, populate_existing=True)
            if not doc:  # deleted while we were indexing it
                return
            log.exception("indexing failed")
            doc.indexed = False
            doc.status_detail = f"{doc.status_detail.split(' | Search index')[0]} | Search index failed: {e}"
        db.commit()


def _run(doc_id: int, force: list[int] | None) -> None:
    with SessionLocal() as db:
        doc = db.get(Document, doc_id)
        try:
            # read into memory so no file handle stays open (Windows cannot delete an open file)
            pdf = fitz.open(stream=(config.DOCS / doc.stored).read_bytes(), filetype="pdf")
            doc.page_count = len(pdf)
            doc.status, doc.status_detail = "processing", "Extracting text"
            db.commit()
            pages = {i + 1: extract_page(pg) for i, pg in enumerate(pdf)}
            targets = force or [i + 1 for i, pg in enumerate(pdf) if needs_ocr(pg)]
            warning = ""
            done: list[int] = []
            if targets:
                doc.status_detail = f"Reading {len(targets)} page(s) with Sarvam Vision"
                db.commit()
                try:
                    for page_no, blocks in ocr.parse_pages(pdf, targets).items():
                        if blocks:
                            pages[page_no] = blocks
                            done.append(page_no)
                except Exception as e:
                    log.exception("ocr failed")
                    warning = f"OCR failed: {e}"
            db.execute(delete(Paragraph).where(Paragraph.document_id == doc_id))
            number, section = 0, ""
            for page_no in sorted(pages):
                for b in pages[page_no]:
                    number += 1
                    if b["kind"] == "heading":
                        section = b["text"][:300]
                    db.add(Paragraph(document_id=doc_id, page=page_no, number=number, section=section,
                                     kind=b["kind"], text=b["text"], bbox=b["bbox"]))
            doc.ocr_pages = sorted(set(done))
            doc.status = "ready" if number else "failed"
            doc.status_detail = warning if number else (warning or "No readable text found")
            db.commit()
        except Exception as e:
            db.rollback()
            if not db.get(Document, doc_id, populate_existing=True):
                return  # deleted while processing
            log.exception("processing failed")
            doc.status, doc.status_detail = "failed", str(e)[:400]
            db.commit()
            return
    index_document(doc_id)
