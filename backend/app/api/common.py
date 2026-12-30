from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models.models import Document, Note, Paragraph, Subject, User

LANGUAGES = {"en-IN": "English", "kn-IN": "Kannada", "hi-IN": "Hindi", "ta-IN": "Tamil", "te-IN": "Telugu",
             "ml-IN": "Malayalam", "mr-IN": "Marathi", "bn-IN": "Bengali", "gu-IN": "Gujarati",
             "pa-IN": "Punjabi", "od-IN": "Odia"}


def own_document(db: Session, user: User, doc_id: int) -> Document:
    d = db.get(Document, doc_id)
    if not d or d.user_id != user.id:
        raise HTTPException(404, "Document not found")
    return d


def own_note(db: Session, user: User, note_id: int) -> Note:
    n = db.get(Note, note_id)
    if not n or n.user_id != user.id:
        raise HTTPException(404, "Note not found")
    return n


def own_paragraph(db: Session, user: User, para_id: int) -> Paragraph:
    p = db.get(Paragraph, para_id)
    if not p:
        raise HTTPException(404, "Passage not found")
    own_document(db, user, p.document_id)
    return p


def own_subjects(db: Session, user: User, ids: list[int]) -> list[Subject]:
    return list(db.scalars(select(Subject).where(Subject.user_id == user.id, Subject.id.in_(ids))))
