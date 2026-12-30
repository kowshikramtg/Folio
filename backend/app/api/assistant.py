import re

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..core.security import current_user
from ..models.models import Exchange, User
from ..schemas.schemas import Ask, FigureAsk, TranslateIn
from ..services import assistant
from ..services.sarvam import chat, translate
from .common import LANGUAGES, own_document

router = APIRouter(prefix="/ai", tags=["assistant"])


def _cited(text: str, sources: list[dict]) -> list[dict]:
    refs = {f"S{n}" for group in re.findall(r"\[([^\]]*)\]", text) for n in re.findall(r"S(\d+)", group)}
    return [s for s in sources if s["ref"] in refs]


@router.post("/ask")
def ask(body: Ask, u: User = Depends(current_user), db: Session = Depends(get_db)):
    doc = own_document(db, u, body.document_id) if body.document_id else None
    text, sources, warning = assistant.answer(
        db, u.id, doc, question=body.question, selection=body.selection, paragraph_id=body.paragraph_id,
        page=body.page, language=LANGUAGES.get(body.language, "English"),
        history=[t.model_dump() for t in body.history], spoken=body.spoken)
    cited = _cited(text, sources)
    # Related material the reader has not reached, surfaced regardless of what the model wrote.
    ahead = [s for s in sources if s["status"] == "unread" and (s.get("score") or 0) > 0.45 and s not in cited][:3]
    ex = Exchange(user_id=u.id, document_id=doc.id if doc else None, question=body.question,
                  selection=body.selection, answer=text, sources=cited)
    db.add(ex)
    db.commit()
    return {"id": ex.id, "answer": text, "sources": cited, "ahead": ahead, "warning": warning}


@router.post("/figure")
def figure(body: FigureAsk, u: User = Depends(current_user), db: Session = Depends(get_db)):
    doc = own_document(db, u, body.document_id)
    around = "\n".join(p.text for p in doc.paragraphs if p.page == body.page)[:3500]
    prompt = (f'This region was cropped from page {body.page} of "{doc.title}".\n'
              f"Text on the same page:\n{around}\n\n"
              f"{body.question or 'Explain this figure, diagram or table.'}\n"
              "Describe its components, how they relate, the process it shows, and how it connects to the page text. "
              "Only name labels and values you can actually read in the image; if something is illegible, say so. "
              f"Answer in {LANGUAGES.get(body.language, 'English')}.")
    text = chat.complete([{"role": "user", "content": [
        {"type": "text", "text": prompt}, {"type": "image_url", "image_url": {"url": body.image}}]}],
        model=chat.VISION_MODEL, max_tokens=1400)
    q = body.question or f"Explain the figure on page {body.page}"
    ex = Exchange(user_id=u.id, document_id=doc.id, question=q, answer=text, sources=[])
    db.add(ex)
    db.commit()
    return {"id": ex.id, "answer": text, "sources": [], "ahead": [], "warning": ""}


@router.post("/translate")
def translate_text(body: TranslateIn, u: User = Depends(current_user)):
    text, model = translate.translate(body.text, body.target, formal=body.formal, source="en-IN")
    return {"text": text, "model": model}
