from functools import lru_cache

from .client import request

STT_MODEL = "saaras:v4"
TTS_MODEL = "bulbul:v4-flash"
TTS_LANGUAGES = {"bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"}


def transcribe(audio: bytes, filename: str, content_type: str, language: str = "unknown") -> dict:
    return request("POST", "/speech-to-text",
                   files={"file": (filename, audio, content_type)},
                   data={"model": STT_MODEL, "mode": "transcribe", "language_code": language},
                   timeout=60).json()


@lru_cache(maxsize=64)  # a spoken answer in a call is requested once per participant
def synthesize(text: str, language: str, pace: float = 1.0) -> str:
    body = {"text": text[:2500], "language_code": language, "model": TTS_MODEL,
            "output_audio_codec": "mp3", "pace": pace}
    return request("POST", "/text-to-speech", json=body, timeout=60).json()["audios"][0]
