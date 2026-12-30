"""Rooms, membership, shared resources and room chat. Every route checks membership first."""
import secrets

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from ..core import config
from ..core.db import get_db
from ..core.security import current_user
from ..models.models import Document, Note, Paragraph, User
from ..models.rooms import AiAction, Member, Message, ReadMark, Room, Share
from ..services.realtime import hub
from .common import own_document, own_note
from .messaging import MessageIn, VoiceForm, audio_response, message_view, save_voice, voice_form
from .realtime import leave_call
from .social import friend_ids, mark_read, person, throttle, unread

router = APIRouter(prefix="/rooms", tags=["study rooms"])
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


class RoomIn(BaseModel):
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")


class JoinIn(BaseModel):
    code: str = Field(min_length=4, max_length=12)


class MemberPatch(BaseModel):
    role: str | None = Field(None, pattern="^(moderator|member)$")
    can_share: bool | None = None


class ShareIn(BaseModel):
    document_id: int | None = None
    note_id: int | None = None


class SharePatch(BaseModel):
    for_ai: bool


def new_code(db: Session) -> str:
    while True:
        code = "".join(secrets.choice(ALPHABET) for _ in range(8))
        if not db.scalar(select(Room).where(Room.code == code)):
            return code


def membership(db: Session, user: User, room_id: int) -> tuple[Room, Member]:
    m = db.get(Member, (room_id, user.id))
    if not m:
        raise HTTPException(404, "Room not found")
    return db.get(Room, room_id), m


def member_ids(db: Session, room_id: int) -> list[int]:
    return list(db.scalars(select(Member.user_id).where(Member.room_id == room_id)))


def changed(db: Session, room_id: int, extra: list[int] = []) -> None:
    hub.publish(member_ids(db, room_id) + list(extra), {"type": "room", "room_id": room_id})


def post_message(db: Session, m: Message) -> dict:
    db.add(m)
    db.commit()
    view = message_view(db, m)
    hub.publish(member_ids(db, m.room_id), {"type": "room.message", "room_id": m.room_id, "message": view})
    return view


def share_of(db: Session, room_id: int, share_id: int) -> Share:
    s = db.get(Share, share_id)
    if not s or s.room_id != room_id:
        raise HTTPException(404, "That resource is no longer shared here")
    return s


def share_view(db: Session, s: Share) -> dict:
    owner = db.get(User, s.user_id)
    base = {"id": s.id, "owner_id": s.user_id, "owner": owner.name, "for_ai": s.for_ai}
    if s.document_id:
        d = db.get(Document, s.document_id)
        return {**base, "kind": "document", "title": d.title, "pages": d.page_count, "status": d.status,
                "indexed": d.indexed, "document_id": d.id}
    n = db.get(Note, s.note_id)
    return {**base, "kind": "note", "title": n.title, "note_id": n.id, "indexed": n.embedding is not None}


def shares(db: Session, room_id: int) -> list[Share]:
    return list(db.scalars(select(Share).where(Share.room_id == room_id).order_by(Share.id)))


@router.get("")
def my_rooms(u: User = Depends(current_user), db: Session = Depends(get_db)):
    out = []
    for m in db.scalars(select(Member).where(Member.user_id == u.id)):
        room = db.get(Room, m.room_id)
        out.append({"id": room.id, "name": room.name, "role": m.role, "members": len(member_ids(db, room.id)),
                    "unread": unread(db, u.id, f"room:{room.id}", Message.room_id == room.id),
                    "in_call": len(hub.participants(room.id))})
    return sorted(out, key=lambda r: r["name"].lower())


@router.post("")
def create(body: RoomIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    room = Room(name=body.name.strip(), code=new_code(db))
    db.add(room)
    db.flush()
    db.add(Member(room_id=room.id, user_id=u.id, role="owner"))
    db.commit()
    return {"id": room.id}


@router.post("/join")
def join(body: JoinIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    throttle(f"join:{u.id}", 10)
    room = db.scalar(select(Room).where(Room.code == body.code.strip().upper()))
    if not room:
        raise HTTPException(404, "No room has that code")
    if not db.get(Member, (room.id, u.id)):
        db.add(Member(room_id=room.id, user_id=u.id))
        db.commit()
        changed(db, room.id)
    return {"id": room.id}


@router.get("/{room_id}")
def detail(room_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    room, me = membership(db, u, room_id)
    members = []
    for m in db.scalars(select(Member).where(Member.room_id == room_id).order_by(Member.joined_at)):
        members.append({**person(db.get(User, m.user_id)), "role": m.role, "can_share": m.can_share})
    return {"id": room.id, "name": room.name, "code": room.code, "role": me.role, "can_share": me.can_share,
            "members": members, "shares": [share_view(db, s) for s in shares(db, room_id)],
            "call": hub.roster(room_id)}


@router.post("/{room_id}/code")
def regenerate(room_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    room, me = membership(db, u, room_id)
    if me.role != "owner":
        raise HTTPException(403, "Only the owner can change the invitation code")
    room.code = new_code(db)
    db.commit()
    changed(db, room_id)
    return {"code": room.code}


@router.post("/{room_id}/invite/{friend}")
def invite(room_id: int, friend: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    membership(db, u, room_id)
    if friend not in friend_ids(db, u.id):
        raise HTTPException(403, "You can only invite your friends")
    if not db.get(Member, (room_id, friend)):
        db.add(Member(room_id=room_id, user_id=friend))
        db.commit()
        changed(db, room_id)
    return {"ok": True}


@router.patch("/{room_id}/members/{uid}")
def patch_member(room_id: int, uid: int, body: MemberPatch, u: User = Depends(current_user), db: Session = Depends(get_db)):
    _, me = membership(db, u, room_id)
    target = db.get(Member, (room_id, uid))
    if not target:
        raise HTTPException(404, "Not a member")
    if target.role == "owner" or me.role == "member" or (body.role and me.role != "owner"):
        raise HTTPException(403, "You do not have permission to change this member")
    if body.role:
        target.role = body.role
    if body.can_share is not None:
        target.can_share = body.can_share
    db.commit()
    changed(db, room_id)
    return {"ok": True}


@router.delete("/{room_id}/members/{uid}", status_code=204)
def remove_member(room_id: int, uid: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    """Leave (yourself) or remove someone. Their shared resources leave with them."""
    room, me = membership(db, u, room_id)
    target = db.get(Member, (room_id, uid))
    if not target:
        return
    if uid != u.id and not (me.role == "owner" or (me.role == "moderator" and target.role == "member")):
        raise HTTPException(403, "You do not have permission to remove this member")
    was_owner = target.role == "owner"
    db.execute(delete(Share).where(Share.room_id == room_id, Share.user_id == uid))
    db.execute(delete(ReadMark).where(ReadMark.user_id == uid, ReadMark.thread == f"room:{room_id}"))
    db.delete(target)
    db.flush()
    rest = db.scalars(select(Member).where(Member.room_id == room_id).order_by(Member.joined_at)).all()
    if not rest:
        db.execute(delete(Message).where(Message.room_id == room_id))
        db.execute(delete(AiAction).where(AiAction.room_id == room_id))
        db.delete(room)
    elif was_owner:
        next((m for m in rest if m.role == "moderator"), rest[0]).role = "owner"
    db.commit()
    for c in hub.participants(room_id):
        if c.user_id == uid:
            hub.send(c.id, {"type": "call.kicked", "room_id": room_id})
            leave_call(c)
    changed(db, room_id, [uid])


@router.post("/{room_id}/shares")
def add_share(room_id: int, body: ShareIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    _, me = membership(db, u, room_id)
    if not me.can_share:
        raise HTTPException(403, "Sharing has been turned off for you in this room")
    if bool(body.document_id) == bool(body.note_id):
        raise HTTPException(422, "Share exactly one document or note")
    if body.document_id:
        own_document(db, u, body.document_id)  # only your own things
        existing = db.scalar(select(Share).where(Share.room_id == room_id, Share.document_id == body.document_id))
    else:
        own_note(db, u, body.note_id)
        existing = db.scalar(select(Share).where(Share.room_id == room_id, Share.note_id == body.note_id))
    if not existing:
        existing = Share(room_id=room_id, user_id=u.id, document_id=body.document_id, note_id=body.note_id)
        db.add(existing)
        db.commit()
        changed(db, room_id)
    return share_view(db, existing)


@router.patch("/{room_id}/shares/{sid}")
def patch_share(room_id: int, sid: int, body: SharePatch, u: User = Depends(current_user), db: Session = Depends(get_db)):
    membership(db, u, room_id)
    s = share_of(db, room_id, sid)
    s.for_ai = body.for_ai
    db.commit()
    changed(db, room_id)
    return share_view(db, s)


@router.delete("/{room_id}/shares/{sid}", status_code=204)
def unshare(room_id: int, sid: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    _, me = membership(db, u, room_id)
    s = share_of(db, room_id, sid)
    if s.user_id != u.id and me.role == "member":
        raise HTTPException(403, "Only the person who shared this, or a moderator, can remove it")
    db.delete(s)
    db.commit()
    changed(db, room_id)


@router.get("/{room_id}/shares/{sid}")
def open_share(room_id: int, sid: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    """Read-only preview. Owners' reading history, highlights and private links are not exposed."""
    membership(db, u, room_id)
    s = share_of(db, room_id, sid)
    view = share_view(db, s)
    if s.document_id:
        d = db.get(Document, s.document_id)
        view["paragraphs"] = [{"id": p.id, "page": p.page, "number": p.number, "section": p.section, "kind": p.kind,
                               "text": p.text, "bbox": p.bbox, "status": "unread"} for p in d.paragraphs]
    else:
        n = db.get(Note, s.note_id)
        view["body"] = n.body
        view["quotes"] = [r.quote for r in n.refs if r.quote]
    return view


@router.get("/{room_id}/shares/{sid}/file")
def share_file(room_id: int, sid: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    membership(db, u, room_id)
    s = share_of(db, room_id, sid)
    if not s.document_id:
        raise HTTPException(404, "Not a document")
    return FileResponse(config.DOCS / db.get(Document, s.document_id).stored, media_type="application/pdf")


@router.get("/{room_id}/messages")
def messages(room_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    membership(db, u, room_id)
    rows = db.scalars(select(Message).where(Message.room_id == room_id).order_by(Message.id.desc()).limit(300)).all()
    mark_read(db, u.id, f"room:{room_id}", Message.room_id == room_id)
    return [message_view(db, m) for m in reversed(rows)]


def passage_ref(db: Session, room_id: int, share_id: int, paragraph_id: int) -> dict:
    s = share_of(db, room_id, share_id)
    p = db.get(Paragraph, paragraph_id)
    if not p or p.document_id != s.document_id:
        raise HTTPException(422, "That passage is not part of the shared document")
    return {"share_id": s.id, "paragraph_id": p.id, "page": p.page, "paragraph": p.number,
            "title": db.get(Document, s.document_id).title, "text": p.text[:240]}


@router.post("/{room_id}/messages")
def send(room_id: int, body: MessageIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    membership(db, u, room_id)
    extra = {}
    if body.passage:
        extra["passage"] = passage_ref(db, room_id, body.passage.share_id, body.passage.paragraph_id)
    return post_message(db, Message(room_id=room_id, sender_id=u.id, body=body.body, extra=extra))


@router.post("/{room_id}/voice")
def send_voice(room_id: int, form: VoiceForm = Depends(voice_form), u: User = Depends(current_user), db: Session = Depends(get_db)):
    membership(db, u, room_id)
    audio, transcript = save_voice(form)
    return post_message(db, Message(room_id=room_id, sender_id=u.id, body=transcript, audio=audio))


@router.get("/{room_id}/audio/{mid}")
def room_audio(room_id: int, mid: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    membership(db, u, room_id)
    m = db.get(Message, mid)
    if not m or m.room_id != room_id or not m.audio:
        raise HTTPException(404, "No recording")
    return audio_response(m.audio)


@router.get("/{room_id}/search")
def search(room_id: int, q: str, u: User = Depends(current_user), db: Session = Depends(get_db)):
    membership(db, u, room_id)
    q = q.strip()[:200]
    if len(q) < 2:
        return {"messages": [], "resources": []}
    msgs = db.scalars(select(Message).where(Message.room_id == room_id, Message.body.icontains(q, autoescape=True))
                      .order_by(Message.id.desc()).limit(30)).all()
    found = []
    for s in shares(db, room_id):
        v = share_view(db, s)
        if s.document_id:
            hits = db.scalars(select(Paragraph).where(Paragraph.document_id == s.document_id,
                                                      Paragraph.text.icontains(q, autoescape=True)).limit(5)).all()
            found += [{"share_id": s.id, "title": v["title"], "paragraph_id": p.id, "page": p.page,
                       "paragraph": p.number, "text": p.text[:200]} for p in hits]
        else:
            n = db.get(Note, s.note_id)
            if q.lower() in f"{n.title} {n.body}".lower():
                found.append({"share_id": s.id, "title": n.title, "text": n.body[:200]})
    return {"messages": [message_view(db, m) for m in msgs], "resources": found}
