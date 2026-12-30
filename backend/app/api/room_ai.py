from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..core.security import current_user
from ..models.models import Note, User
from ..models.rooms import AiAction, Message
from ..services import room_ai
from ..services.realtime import hub
from ..services.sarvam import embeddings
from ..services.sarvam.client import SarvamError
from .common import LANGUAGES
from .rooms import member_ids, membership, post_message
from .social import throttle
from .visuals import build_visual

router = APIRouter(prefix="/rooms", tags=["room ai"])


class RoomAsk(BaseModel):
    question: str = Field(min_length=1, max_length=2000, pattern=r"\S")
    language: str = Field("en-IN", pattern=r"^[a-z]{2,3}-IN$")
    spoken: bool = False


def thinking(db: Session, room_id: int, on: bool) -> None:
    hub.publish(member_ids(db, room_id), {"type": "room.thinking", "room_id": room_id, "on": on})


def respond(db: Session, room_id: int, u: User, body: RoomAsk, asked_id: int) -> tuple[str, dict]:
    language = LANGUAGES.get(body.language, "English")
    wants = room_ai.intent(body.question)
    action, topic = wants.get("action", "answer"), wants.get("topic", "")
    if body.spoken and action in ("test", "concept_map", "flowchart", "copy_note"):
        spoken_note = " It is on the room screen."
    else:
        spoken_note = ""
    items = room_ai.knowledge(db, room_id)
    talk = room_ai.discussion(db, room_id, action == "summary", asked_id)

    if action == "copy_note":
        member = wants.get("member", "").lower()
        notes = [i for i in items if i.get("note") and i["owner"] != u.name]
        notes = [i for i in notes if member in i["owner"].lower()] or notes
        picked = room_ai.pick_excerpt(body.question, room_ai.label(notes)) if notes else None
        if not picked:
            return "I could not find a matching passage in the notes others have shared for AI.", {}
        note, excerpt, title = picked
        a = AiAction(room_id=room_id, user_id=u.id, payload={
            "share_id": note["share_id"], "title": title, "excerpt": excerpt, "from": note["owner"], "note": note["title"]})
        db.add(a)
        db.commit()
        return (f"Ready to copy this into {u.name}'s notes. Nothing is saved until {u.name} confirms." + spoken_note,
                {"action": {"id": a.id, "for": u.id, "title": title, "excerpt": excerpt, "from": note["owner"], "done": False}})

    if not items and action != "summary":
        return "Nothing is shared for AI yet. Share a document or note, or switch AI on for one, and ask again.", {}

    overview = action in ("summary", "test", "concept_map", "flowchart") and not topic
    k = {"test": 18, "summary": 18, "concept_map": 14, "flowchart": 14}.get(action, 10)
    refs = room_ai.label(room_ai.select_items(items, topic or body.question, k, overview))

    if action == "test":
        count = max(1, min(10, wants.get("count") or 5))
        questions = room_ai.quiz(refs, count, topic, language)
        if not questions:
            raise HTTPException(502, "No usable questions were generated. Please try again.")
        return f"Here is a {len(questions)}-question test from the shared material." + spoken_note, {"quiz": questions}
    if action in ("concept_map", "flowchart"):
        text = "\n".join(i["text"] for i in refs.values())
        if "discuss" in body.question.lower() or "we " in body.question.lower():
            text = f"Group discussion:\n{talk[-3000:]}\n\nShared material:\n{text}"
        visual = build_visual(action, text[:6000], language)
        return f"{visual['spec']['title']}." + spoken_note, {"visual": visual, "sources": [room_ai.public(r, i) for r, i in refs.items()][:6]}
    text = room_ai.answer(body.question, refs, talk, u.name, language, body.spoken)
    return text, {"sources": room_ai.cited(text, refs)}


@router.post("/{room_id}/ai")
def ask(room_id: int, body: RoomAsk, u: User = Depends(current_user), db: Session = Depends(get_db)):
    membership(db, u, room_id)
    throttle(f"ai:{u.id}", 15)
    asked = post_message(db, Message(room_id=room_id, sender_id=u.id, channel="ai", body=body.question.strip()))
    thinking(db, room_id, True)
    try:
        text, extra = respond(db, room_id, u, body, asked["id"])
    finally:
        thinking(db, room_id, False)
    membership(db, u, room_id)  # may have been removed while the model was working
    reply = post_message(db, Message(room_id=room_id, channel="ai", body=text, extra={**extra, "asked_by": u.id}))
    if body.spoken:  # everyone on the call hears the same answer
        hub.publish_call(room_id, {"type": "ai.speak", "room_id": room_id, "message_id": reply["id"],
                                   "text": text, "language": body.language})
    return reply


@router.post("/{room_id}/ai/actions/{action_id}")
def confirm(room_id: int, action_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    membership(db, u, room_id)
    a = db.get(AiAction, action_id)
    if not a or a.room_id != room_id or a.user_id != u.id:
        raise HTTPException(404, "That action is not yours to confirm")
    if a.done:
        raise HTTPException(409, "Already saved")
    p = a.payload
    if not any(i["share_id"] == p["share_id"] for i in room_ai.knowledge(db, room_id)):
        raise HTTPException(409, "That note is no longer shared with the room")
    note = Note(user_id=u.id, title=p["title"], kind="passage",
                body=f"{p['excerpt']}\n\n— Copied from {p['from']}'s note “{p['note']}” in a study room.")
    try:
        note.embedding = embeddings.embed_documents([(note.title, note.body)])[0]
    except SarvamError:
        note.embedding = None
    a.done = True
    db.add(note)
    for m in db.query(Message).filter(Message.room_id == room_id, Message.channel == "ai"):
        action = (m.extra or {}).get("action")
        if action and action["id"] == a.id:
            m.extra = {**m.extra, "action": {**action, "done": True}}
    db.commit()
    return {"note_id": note.id}
