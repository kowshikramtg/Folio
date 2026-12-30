import os
import secrets
from pathlib import Path

from dotenv import load_dotenv

BACKEND = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND / ".env")

DATA = BACKEND / "uploads"
DOCS = DATA / "documents"
AUDIO = DATA / "audio"
for d in (DOCS, AUDIO):
    d.mkdir(parents=True, exist_ok=True)

SARVAM_API_KEY = os.getenv("SARVAM_API_KEY", "")
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{(BACKEND / 'folio.db').as_posix()}")
MAX_UPLOAD_BYTES = 30 * 1024 * 1024
MAX_PAGES = 120


def _jwt_secret() -> str:
    if os.getenv("JWT_SECRET"):
        return os.environ["JWT_SECRET"]
    f = DATA / ".jwt_secret"
    if not f.exists():
        f.write_text(secrets.token_hex(32))
    return f.read_text().strip()


JWT_SECRET = _jwt_secret()
