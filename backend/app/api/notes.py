import logging
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..core import config
from ..core.db import get_db
from ..core.security import current_user
from ..models.models import Document, Note, NoteRef, Paragraph, User, now
from ..schemas.schemas import NoteIn
from ..services import retrieval
from ..services.sarvam import embeddings
from ..services.sarvam.client import SarvamError
from .common import own_document, own_note, own_paragraph, own_subjects

router = APIRouter(prefix="/notes", tags=["notes"])


def view(db: Session, n: Note) -> dict:
    refs = []
    for r in n.refs:
        d = db.get(Document, r.document_id)
        p = db.get(Paragraph, r.paragraph_id) if r.paragraph_id else None
        refs.append({"document_id": r.document_id, "document": d.title if d else "", "paragraph_id": r.paragraph_id,
                     "page": p.page if p else None, "paragraph": p.number if p else None, "quote": r.quote})
    return {"id": n.id, "title": n.title, "body": n.body, "kind": n.kind, "audio": bool(n.audio),
            "indexed": n.embedding is not None, "updated_at": n.updated_at.isoformat() + "Z",
            "subjects": [{"id": s.id, "name": s.name} for s in n.subjects], "refs": refs}


def _apply(db: Session, u: User, n: Note, body: NoteIn) -> None:
    n.title, n.body, n.kind, n.updated_at = body.title, body.body, body.kind, now()
    if body.audio and (config.AUDIO / f"{u.id}_{body.audio}").exists():
        n.audio = body.audio
    n.subjects = own_subjects(db, u, body.subject_ids)
    refs = []
    for r in body.refs:
        own_document(db, u, r.document_id)
        if r.paragraph_id and own_paragraph(db, u, r.paragraph_id).document_id != r.document_id:
            raise HTTPException(422, "Passage does not belong to that document")
        refs.append(NoteRef(document_id=r.document_id, paragraph_id=r.paragraph_id, quote=r.quote))
    n.refs = refs
    try:
        n.embedding = embeddings.embed_documents([(n.title, f"{n.body}\n" + "\n".join(r.quote for r in refs))])[0]
    except SarvamError:
        logging.getLogger("folio").exception("note embedding failed")
        n.embedding = None  # saved anyway; surfaced to the UI as "not searchable by meaning"


@router.get("")
def list_notes(q: str = "", document_id: int | None = None, subject_id: int | None = None,
               u: User = Depends(current_user), db: Session = Depends(get_db)):
    stmt = select(Note).where(Note.user_id == u.id)
    if q.strip():
        stmt = stmt.where(or_(Note.title.icontains(q.strip()), Note.body.icontains(q.strip())))
    rows = db.scalars(stmt.order_by(Note.updated_at.desc())).all()
    if document_id:
        rows = [n for n in rows if any(r.document_id == document_id for r in n.refs)]
    if subject_id:
        rows = [n for n in rows if any(s.id == subject_id for s in n.subjects)]
    return [view(db, n) for n in rows]


@router.get("/related")
def related(q: str, u: User = Depends(current_user), db: Session = Depends(get_db)):
    return retrieval.search(db, u.id, q[:2000], k=6)


@router.post("")
def create(body: NoteIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    n = Note(user_id=u.id, title=body.title)
    db.add(n)
    _apply(db, u, n, body)
    db.commit()
    return view(db, n)


@router.put("/{note_id}")
def update(note_id: int, body: NoteIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    n = own_note(db, u, note_id)
    _apply(db, u, n, body)
    db.commit()
    return view(db, n)


@router.delete("/{note_id}", status_code=204)
def remove(note_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    n = own_note(db, u, note_id)
    if n.audio:
        (config.AUDIO / f"{u.id}_{n.audio}").unlink(missing_ok=True)
    db.delete(n)
    db.commit()


@router.post("/audio")
async def upload_audio(file: UploadFile = File(...), u: User = Depends(current_user)):
    data = await file.read(8 * 1024 * 1024 + 1)
    if not data or len(data) > 8 * 1024 * 1024:
        raise HTTPException(413, "Recording is empty or too large")
    ct = (file.content_type or "").split(";")[0]
    ext = {"audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg", "audio/wav": "wav"}.get(ct)
    if not ext:
        raise HTTPException(415, "Unsupported audio format")
    name = f"{uuid.uuid4().hex}.{ext}"
    (config.AUDIO / f"{u.id}_{name}").write_bytes(data)
    return {"audio": name}


@router.get("/{note_id}/audio")
def get_audio(note_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    n = own_note(db, u, note_id)
    if not n.audio:
        raise HTTPException(404, "No recording")
    return FileResponse(config.AUDIO / f"{u.id}_{n.audio}")
