from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from ..core.security import current_user
from ..models.models import User
from ..schemas.schemas import SpeakIn
from ..services.sarvam import speech

router = APIRouter(prefix="/speech", tags=["speech"])


@router.post("/transcribe")
async def transcribe(file: UploadFile = File(...), language: str = Form("unknown"),
                     u: User = Depends(current_user)):
    data = await file.read(8 * 1024 * 1024 + 1)
    if len(data) < 800:
        raise HTTPException(422, "The recording was too short")
    if len(data) > 8 * 1024 * 1024:
        raise HTTPException(413, "Recording is too large")
    ct = (file.content_type or "audio/webm").split(";")[0]
    out = speech.transcribe(data, file.filename or "speech.webm", ct, language)
    if not out.get("transcript", "").strip():
        raise HTTPException(422, "No speech was recognised. Please try again.")
    return {"transcript": out["transcript"], "language": out.get("language_code")}


@router.post("/speak")
def speak(body: SpeakIn, u: User = Depends(current_user)):
    if body.language not in speech.TTS_LANGUAGES:
        raise HTTPException(422, "Spoken output is not available in this language")
    return {"audio": speech.synthesize(body.text, body.language, body.pace), "mime": "audio/mpeg"}
