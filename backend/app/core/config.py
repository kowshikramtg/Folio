import os
import secrets
import json
from pathlib import Path

from dotenv import load_dotenv

BACKEND = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND / ".env")

DATA = Path(os.getenv("FOLIO_DATA") or BACKEND / "uploads")
DOCS = DATA / "documents"
AUDIO = DATA / "audio"
for d in (DOCS, AUDIO):
    d.mkdir(parents=True, exist_ok=True)

SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "")
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{(BACKEND / 'folio.db').as_posix()}")
MAX_UPLOAD_BYTES = 30 * 1024 * 1024
MAX_PAGES = 120
MAX_CALL = 6  # mesh audio: every participant sends to every other
ICE_SERVERS = json.loads(os.getenv("ICE_SERVERS") or '[{"urls": "stun:stun.l.google.com:19302"}]')


def _jwt_secret() -> str:
    if os.getenv("JWT_SECRET"):
        return os.environ["JWT_SECRET"]
    f = DATA / ".jwt_secret"
    if not f.exists():
        f.write_text(secrets.token_hex(32))
    return f.read_text().strip()


JWT_SECRET = _jwt_secret()
