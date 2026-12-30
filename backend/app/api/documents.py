import uuid

import fitz
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..core import config
from ..core.db import get_db
from ..core.security import current_user
from ..models.models import Document, Exchange, Highlight, NoteRef, Paragraph, Subject, User, now
from ..schemas.schemas import DocumentPatch, HighlightIn, Progress, SubjectIn
from ..services import processing
from ..services.retrieval import familiarity
from .common import own_document, own_paragraph, own_subjects

router = APIRouter(tags=["library"])


def summary(db: Session, d: Document) -> dict:
    total, read, understood = db.execute(
        select(func.count(), func.count(Paragraph.encountered_at), func.count(Paragraph.understood_at))
        .where(Paragraph.document_id == d.id, Paragraph.kind != "heading")).one()
    return {"id": d.id, "title": d.title, "page_count": d.page_count, "status": d.status,
            "status_detail": d.status_detail, "indexed": d.indexed, "ocr_pages": d.ocr_pages,
            "last_page": d.last_page, "last_read_at": d.last_read_at and d.last_read_at.isoformat() + "Z",
            "visited_pages": d.visited_pages, "bookmarks": d.bookmarks,
            "subjects": [{"id": s.id, "name": s.name} for s in d.subjects],
            "paragraphs_total": total, "paragraphs_read": read, "paragraphs_understood": understood,
            "percent": round(100 * read / total) if total else 0}


@router.get("/subjects")
def subjects(u: User = Depends(current_user), db: Session = Depends(get_db)):
    return [{"id": s.id, "name": s.name}
            for s in db.scalars(select(Subject).where(Subject.user_id == u.id).order_by(Subject.name))]


@router.post("/subjects")
def add_subject(body: SubjectIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    s = db.scalar(select(Subject).where(Subject.user_id == u.id, Subject.name == body.name))
    if not s:
        s = Subject(user_id=u.id, name=body.name)
        db.add(s)
        db.commit()
    return {"id": s.id, "name": s.name}


@router.delete("/subjects/{sid}", status_code=204)
def del_subject(sid: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    for s in own_subjects(db, u, [sid]):
        db.delete(s)
    db.commit()


@router.get("/documents")
def documents(u: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Document).where(Document.user_id == u.id).order_by(Document.created_at.desc()))
    return [summary(db, d) for d in rows]


@router.post("/documents")
async def upload(file: UploadFile = File(...), subject_ids: str = Form(""),
                 u: User = Depends(current_user), db: Session = Depends(get_db)):
    data = await file.read(config.MAX_UPLOAD_BYTES + 1)
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File is larger than 30 MB")
    name = (file.filename or "document").replace("\\", "/").split("/")[-1][:250]
    ext = name.rsplit(".", 1)[-1].lower()
    kinds = {"pdf": "pdf", "png": "png", "jpg": "jpeg", "jpeg": "jpeg", "txt": "txt", "md": "txt"}
    if ext not in kinds:
        raise HTTPException(415, "Upload a PDF, image (PNG/JPEG), or text file")
    try:
        src = fitz.open(stream=data, filetype=kinds[ext])
        if ext != "pdf":
            data = src.convert_to_pdf()  # one rendering path for every format
            src = fitz.open(stream=data, filetype="pdf")
        if src.needs_pass:
            raise HTTPException(422, "Password-protected PDFs are not supported")
        pages = len(src)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, "This file could not be opened. It may be damaged.")
    if not 0 < pages <= config.MAX_PAGES:
        raise HTTPException(422, f"Documents must have 1 to {config.MAX_PAGES} pages")
    stored = f"{uuid.uuid4().hex}.pdf"
    (config.DOCS / stored).write_bytes(data)
    ids = [int(x) for x in subject_ids.split(",") if x.strip().isdigit()]
    d = Document(user_id=u.id, title=name.rsplit(".", 1)[0].replace("_", " "), filename=name,
                 stored=stored, page_count=pages, subjects=own_subjects(db, u, ids))
    db.add(d)
    db.commit()
    processing.start(d.id)
    return summary(db, d)


@router.get("/documents/{doc_id}")
def get_document(doc_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    d = own_document(db, u, doc_id)
    highlights = db.scalars(select(Highlight).where(Highlight.document_id == d.id).order_by(Highlight.page))
    return {**summary(db, d),
            "paragraphs": [{"id": p.id, "page": p.page, "number": p.number, "section": p.section, "kind": p.kind,
                            "text": p.text, "bbox": p.bbox, "status": familiarity(p)} for p in d.paragraphs],
            "highlights": [{"id": h.id, "page": h.page, "text": h.text, "rects": h.rects,
                            "paragraph_id": h.paragraph_id} for h in highlights]}


@router.patch("/documents/{doc_id}")
def patch_document(doc_id: int, body: DocumentPatch, u: User = Depends(current_user), db: Session = Depends(get_db)):
    d = own_document(db, u, doc_id)
    if body.title:
        d.title = body.title
    if body.subject_ids is not None:
        d.subjects = own_subjects(db, u, body.subject_ids)
    if body.last_page:
        d.last_page = body.last_page
    if body.bookmarks is not None:
        d.bookmarks = sorted({p for p in body.bookmarks if 1 <= p <= d.page_count})
    db.commit()
    return summary(db, d)


@router.delete("/documents/{doc_id}", status_code=204)
def delete_document(doc_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    d = own_document(db, u, doc_id)
    path = config.DOCS / d.stored
    db.execute(delete(Highlight).where(Highlight.document_id == d.id))
    db.execute(delete(Exchange).where(Exchange.document_id == d.id))
    db.execute(delete(NoteRef).where(NoteRef.document_id == d.id))  # notes themselves survive
    db.delete(d)
    db.commit()
    path.unlink(missing_ok=True)


@router.get("/documents/{doc_id}/file")
def document_file(doc_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    d = own_document(db, u, doc_id)
    return FileResponse(config.DOCS / d.stored, media_type="application/pdf")


@router.post("/documents/{doc_id}/reprocess")
def reprocess(doc_id: int, page: int | None = None, u: User = Depends(current_user), db: Session = Depends(get_db)):
    """No page: retry failed indexing. With a page: re-read that page with Sarvam Vision."""
    d = own_document(db, u, doc_id)
    if d.status == "processing":
        raise HTTPException(409, "Already processing")
    if page is None:
        processing.index_document(d.id)
        db.refresh(d)
        return summary(db, d)
    if not 1 <= page <= d.page_count:
        raise HTTPException(422, "No such page")
    if any(p.encountered_at for p in d.paragraphs):
        raise HTTPException(409, "Re-reading replaces paragraph ids, so it is only allowed before you start reading")
    d.status = "processing"
    db.commit()
    processing.start(d.id, sorted(set(d.ocr_pages + [page])))
    return summary(db, d)


@router.post("/documents/{doc_id}/progress")
def progress(doc_id: int, body: Progress, u: User = Depends(current_user), db: Session = Depends(get_db)):
    """A paragraph counts as read only after its accumulated on-screen time reaches a length-based threshold."""
    d = own_document(db, u, doc_id)
    page = min(body.page, max(d.page_count, 1))
    d.last_page, d.last_read_at = page, now()
    seen = {s.paragraph_id: s.seconds for s in body.seen}
    newly = []
    rows = db.scalars(select(Paragraph).where(Paragraph.document_id == d.id, Paragraph.id.in_(seen)))
    for p in rows:
        p.dwell += seen[p.id]
        need = min(20.0, max(3.0, len(p.text.split()) / 5))  # ~5 words/s is already a fast read
        if not p.encountered_at and p.dwell >= need:
            p.encountered_at = now()
            newly.append(p.id)
    if seen and page not in d.visited_pages:
        d.visited_pages = sorted([*d.visited_pages, page])
    db.commit()
    return {"newly_read": newly, "percent": summary(db, d)["percent"]}


@router.post("/paragraphs/{pid}/understood")
def understood(pid: int, value: bool = True, u: User = Depends(current_user), db: Session = Depends(get_db)):
    p = own_paragraph(db, u, pid)
    p.understood_at = now() if value else None
    if value and not p.encountered_at:
        p.encountered_at = now()
    db.commit()
    return {"status": familiarity(p)}


@router.post("/documents/{doc_id}/highlights")
def add_highlight(doc_id: int, body: HighlightIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    d = own_document(db, u, doc_id)
    pid = body.paragraph_id
    if pid and own_paragraph(db, u, pid).document_id != d.id:
        pid = None
    h = Highlight(document_id=d.id, page=body.page, text=body.text, rects=body.rects, paragraph_id=pid)
    db.add(h)
    db.commit()
    return {"id": h.id, "page": h.page, "text": h.text, "rects": h.rects, "paragraph_id": h.paragraph_id}


@router.delete("/highlights/{hid}", status_code=204)
def del_highlight(hid: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    h = db.get(Highlight, hid)
    if h:
        own_document(db, u, h.document_id)
        db.delete(h)
        db.commit()


@router.get("/documents/{doc_id}/history")
def history(doc_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    d = own_document(db, u, doc_id)
    rows = db.scalars(select(Exchange).where(Exchange.document_id == d.id).order_by(Exchange.id))
    return [{"id": e.id, "question": e.question, "selection": e.selection, "answer": e.answer,
             "sources": e.sources} for e in rows]
