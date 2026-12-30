"""Cross-document retrieval that keeps track of what the reader has actually seen."""
import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models.models import Document, Note, Paragraph
from .sarvam import embeddings


def familiarity(p: Paragraph) -> str:
    if p.understood_at:
        return "understood"
    return "read" if p.encountered_at else "unread"


def paragraph_source(p: Paragraph, title: str, score: float | None = None) -> dict:
    return {"type": "passage", "document_id": p.document_id, "document": title, "paragraph_id": p.id,
            "paragraph": p.number, "page": p.page, "section": p.section, "text": p.text,
            "status": familiarity(p), "score": score}


def note_source(n: Note, score: float | None = None) -> dict:
    return {"type": "note", "note_id": n.id, "title": n.title, "text": n.body, "status": "saved", "score": score}


def search(db: Session, user_id: int, query: str, k: int = 8, kinds: tuple = ("passage", "note"),
           exclude: set[int] | None = None) -> list[dict]:
    q = embeddings.embed_query(query)
    scored: list[tuple[float, dict]] = []
    if "passage" in kinds:
        rows = db.execute(
            select(Paragraph, Document.title).join(Document, Document.id == Paragraph.document_id)
            .where(Document.user_id == user_id, Paragraph.embedding.is_not(None), Paragraph.kind != "heading"))
        for p, title in rows:
            if exclude and p.id in exclude:
                continue
            s = float(np.dot(q, np.frombuffer(p.embedding, dtype=np.float32)))
            scored.append((s, paragraph_source(p, title, round(s, 3))))
    if "note" in kinds:
        for n in db.scalars(select(Note).where(Note.user_id == user_id, Note.embedding.is_not(None))):
            s = float(np.dot(q, np.frombuffer(n.embedding, dtype=np.float32)))
            scored.append((s, note_source(n, round(s, 3))))
    scored.sort(key=lambda x: -x[0])
    return [d for _, d in scored[:k]]
