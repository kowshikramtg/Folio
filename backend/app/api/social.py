"""Friends and private conversations."""
import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..core.db import get_db
from ..core.security import current_user
from ..models.models import User
from ..models.rooms import Friendship, Message, ReadMark
from ..services.realtime import hub
from .messaging import MessageIn, VoiceForm, message_view, save_voice, voice_form

router = APIRouter(prefix="/social", tags=["social"])
_hits: dict[str, deque] = defaultdict(deque)


def throttle(key: str, limit: int = 20, window: int = 60) -> None:
    q, t = _hits[key], time.time()
    while q and q[0] < t - window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "Too many attempts. Wait a minute and try again.")
    q.append(t)


def pair(a: int, b: int) -> tuple[int, int]:
    return (a, b) if a < b else (b, a)


def friendship(db: Session, a: int, b: int) -> Friendship | None:
    low, high = pair(a, b)
    return db.scalar(select(Friendship).where(Friendship.low_id == low, Friendship.high_id == high))


def friend_ids(db: Session, uid: int) -> list[int]:
    rows = db.scalars(select(Friendship).where(Friendship.accepted, or_(Friendship.low_id == uid, Friendship.high_id == uid)))
    return [f.high_id if f.low_id == uid else f.low_id for f in rows]


def masked(email: str) -> str:
    name, _, domain = email.partition("@")
    return f"{name[:2]}…@{domain}"


def person(u: User) -> dict:
    return {"id": u.id, "name": u.name, "handle": masked(u.email), "online": hub.online(u.id)}


def thread_key(a: int, b: int) -> str:
    return "%d:%d" % pair(a, b)


def unread(db: Session, uid: int, thread: str, where) -> int:
    mark = db.get(ReadMark, (uid, thread))
    return db.scalar(select(func.count()).select_from(Message).where(
        where, Message.id > (mark.last_id if mark else 0), or_(Message.sender_id.is_(None), Message.sender_id != uid)))


def mark_read(db: Session, uid: int, thread: str, where) -> None:
    last = db.scalar(select(func.max(Message.id)).where(where)) or 0
    mark = db.get(ReadMark, (uid, thread))
    if mark:
        mark.last_id = last
    else:
        db.add(ReadMark(user_id=uid, thread=thread, last_id=last))
    db.commit()


@router.get("/search")
def search(q: str, u: User = Depends(current_user), db: Session = Depends(get_db)):
    q = q.strip()
    if len(q) < 2:
        return []
    throttle(f"search:{u.id}", 40)
    # names match partially; emails only exactly, so addresses cannot be harvested
    where = User.email == q.lower() if "@" in q else User.name.icontains(q, autoescape=True)
    out = []
    for other in db.scalars(select(User).where(where, User.id != u.id).limit(10)):
        f = friendship(db, u.id, other.id)
        out.append({**person(other), "online": False,
                    "state": "none" if not f else "friends" if f.accepted else "sent" if f.requester_id == u.id else "received"})
    return out


@router.get("/friends")
def friends(u: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Friendship).where(or_(Friendship.low_id == u.id, Friendship.high_id == u.id))).all()
    out = {"friends": [], "incoming": [], "outgoing": []}
    for f in rows:
        other = db.get(User, f.high_id if f.low_id == u.id else f.low_id)
        if f.accepted:
            key = thread_key(u.id, other.id)
            last = db.scalar(select(Message).where(Message.dm == key).order_by(Message.id.desc()).limit(1))
            out["friends"].append({**person(other), "unread": unread(db, u.id, f"dm:{key}", Message.dm == key),
                                   "last": last and (last.body or "Voice message")[:80], "last_id": last.id if last else 0})
        else:
            p = {**person(other), "online": False}
            out["outgoing" if f.requester_id == u.id else "incoming"].append(p)
    out["friends"].sort(key=lambda x: -x["last_id"])
    return out


@router.post("/friends/{other}")
def request_or_accept(other: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    """Sends a request, or accepts the one already received from this person."""
    if other == u.id or not db.get(User, other):
        raise HTTPException(404, "Person not found")
    f = friendship(db, u.id, other)
    if not f:
        throttle(f"request:{u.id}", 20)
        low, high = pair(u.id, other)
        f = Friendship(low_id=low, high_id=high, requester_id=u.id)
        db.add(f)
    elif not f.accepted and f.requester_id != u.id:
        f.accepted = True
    db.commit()
    hub.publish([u.id, other], {"type": "friends"})
    return {"accepted": f.accepted}


@router.delete("/friends/{other}", status_code=204)
def remove(other: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    f = friendship(db, u.id, other)
    if f:
        db.delete(f)
        db.commit()
        hub.publish([u.id, other], {"type": "friends"})


def _require_friend(db: Session, u: User, other: int) -> User:
    f = friendship(db, u.id, other)
    if not f or not f.accepted:
        raise HTTPException(404, "You can only message friends")
    return db.get(User, other)


@router.get("/dm/{other}")
def conversation(other: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    peer = _require_friend(db, u, other)
    key = thread_key(u.id, other)
    rows = db.scalars(select(Message).where(Message.dm == key).order_by(Message.id.desc()).limit(200)).all()
    mark_read(db, u.id, f"dm:{key}", Message.dm == key)
    return {"peer": person(peer), "messages": [message_view(db, m) for m in reversed(rows)]}


def _deliver(db: Session, u: User, other: int, m: Message) -> dict:
    db.add(m)
    db.commit()
    view = message_view(db, m)
    hub.publish([u.id, other], {"type": "dm", "users": [u.id, other], "message": view})
    return view


@router.post("/dm/{other}")
def send(other: int, body: MessageIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    _require_friend(db, u, other)
    return _deliver(db, u, other, Message(dm=thread_key(u.id, other), sender_id=u.id, body=body.body))


@router.post("/dm/{other}/voice")
def send_voice(other: int, form: VoiceForm = Depends(voice_form), u: User = Depends(current_user), db: Session = Depends(get_db)):
    _require_friend(db, u, other)
    audio, transcript = save_voice(form)
    return _deliver(db, u, other, Message(dm=thread_key(u.id, other), sender_id=u.id, body=transcript, audio=audio))


@router.get("/dm/{other}/audio/{mid}")
def dm_audio(other: int, mid: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    from .messaging import audio_response
    _require_friend(db, u, other)
    m = db.get(Message, mid)
    if not m or m.dm != thread_key(u.id, other) or not m.audio:
        raise HTTPException(404, "No recording")
    return audio_response(m.audio)
