"""Study Rooms tables. Additive only: nothing here alters the existing schema."""
from datetime import datetime

from sqlalchemy import JSON, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from ..core.db import Base
from .models import now


class Friendship(Base):
    __tablename__ = "friendships"
    __table_args__ = (UniqueConstraint("low_id", "high_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    low_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    high_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    requester_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    accepted: Mapped[bool] = mapped_column(default=False)


class Room(Base):
    __tablename__ = "rooms"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    code: Mapped[str] = mapped_column(String(12), unique=True)
    created_at: Mapped[datetime] = mapped_column(default=now)


class Member(Base):
    __tablename__ = "room_members"
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    role: Mapped[str] = mapped_column(String(10), default="member")  # owner | moderator | member
    can_share: Mapped[bool] = mapped_column(default=True)
    joined_at: Mapped[datetime] = mapped_column(default=now)


class Share(Base):
    """A revocable grant: room members may read this document or note while the row exists."""
    __tablename__ = "room_shares"
    __table_args__ = (UniqueConstraint("room_id", "document_id"), UniqueConstraint("room_id", "note_id"))
    id: Mapped[int] = mapped_column(primary_key=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    document_id: Mapped[int | None] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), default=None)
    note_id: Mapped[int | None] = mapped_column(ForeignKey("notes.id", ondelete="CASCADE"), default=None)
    for_ai: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(default=now)


class Message(Base):
    __tablename__ = "messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    room_id: Mapped[int | None] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"), index=True, default=None)
    dm: Mapped[str | None] = mapped_column(String(40), index=True, default=None)  # "lowid:highid"
    sender_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), default=None)  # None = Folio
    channel: Mapped[str] = mapped_column(String(4), default="chat")  # chat | ai
    body: Mapped[str] = mapped_column(Text, default="")
    audio: Mapped[str | None] = mapped_column(String(100), default=None)
    extra: Mapped[dict] = mapped_column(JSON, default=dict)  # passage ref, sources, quiz, visual, action
    created_at: Mapped[datetime] = mapped_column(default=now)


class ReadMark(Base):
    __tablename__ = "read_marks"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    thread: Mapped[str] = mapped_column(String(40), primary_key=True)  # "room:5" or "dm:1:2"
    last_id: Mapped[int] = mapped_column(default=0)


class AiAction(Base):
    """Something Folio proposed that changes the requester's own notes; runs only after they confirm."""
    __tablename__ = "ai_actions"
    id: Mapped[int] = mapped_column(primary_key=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    payload: Mapped[dict] = mapped_column(JSON)
    done: Mapped[bool] = mapped_column(default=False)
