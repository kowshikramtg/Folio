"""Message shapes and voice-message handling shared by private and room chat."""
import logging
import uuid
from dataclasses import dataclass

from fastapi import File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from ..core import config
from ..models.models import User
from ..models.rooms import Message
from ..services.sarvam import speech
from ..services.sarvam.client import SarvamError


class Passage(BaseModel):
    share_id: int
    paragraph_id: int


class MessageIn(BaseModel):
    body: str = Field(min_length=1, max_length=4000)
    passage: Passage | None = None

    @field_validator("body")
    @classmethod
    def strip(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Message is empty")
        return v.strip()


@dataclass
class VoiceForm:
    data: bytes
    content_type: str


def voice_form(file: UploadFile = File(...)) -> VoiceForm:
    data = file.file.read(8 * 1024 * 1024 + 1)
    if len(data) < 800:
        raise HTTPException(422, "The recording was too short")
    if len(data) > 8 * 1024 * 1024:
        raise HTTPException(413, "Recording is too large")
    return VoiceForm(data, (file.content_type or "").split(";")[0])


def save_voice(form: VoiceForm) -> tuple[str, str]:
    ext = {"audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg", "audio/wav": "wav"}.get(form.content_type)
    if not ext:
        raise HTTPException(415, "Unsupported audio format")
    name = f"msg_{uuid.uuid4().hex}.{ext}"
    (config.AUDIO / name).write_bytes(form.data)
    try:  # the transcript makes voice messages searchable and readable by the room AI
        text = speech.transcribe(form.data, name, form.content_type).get("transcript", "")
    except SarvamError:
        logging.getLogger("folio").exception("voice message transcription failed")
        text = ""
    return name, text.strip()


def audio_response(name: str) -> FileResponse:
    return FileResponse(config.AUDIO / name)


def message_view(db: Session, m: Message) -> dict:
    sender = db.get(User, m.sender_id) if m.sender_id else None
    return {"id": m.id, "sender_id": m.sender_id, "sender": sender.name if sender else "Folio", "channel": m.channel,
            "body": m.body, "audio": bool(m.audio), "extra": m.extra or {}, "created_at": m.created_at.isoformat() + "Z"}
