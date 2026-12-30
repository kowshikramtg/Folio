import logging
import mimetypes

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import select

from .api import assistant, auth, checks, documents, notes, realtime, room_ai, rooms, social, speech, visuals
from .core import config
from .core.db import Base, SessionLocal, engine
from .models import models
from .models import rooms as room_models  # noqa: F401  (registers tables)
from .services.sarvam.client import SarvamError

mimetypes.add_type("text/javascript", ".mjs")  # Windows registry may not know .mjs
logging.basicConfig(level=logging.INFO)
Base.metadata.create_all(engine)

with SessionLocal() as db:  # jobs do not survive a restart
    for d in db.scalars(select(models.Document).where(models.Document.status == "processing")):
        d.status, d.status_detail = "failed", "Processing was interrupted. Delete and upload again."
    db.commit()

app = FastAPI(title="Folio API")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(SarvamError)
def sarvam_error(_: Request, e: SarvamError):
    return JSONResponse({"detail": str(e)}, status_code=e.status)


for r in (auth, documents, notes, assistant, speech, checks, visuals, social, rooms, room_ai, realtime):
    app.include_router(r.router, prefix="/api")


@app.get("/api/health")
def health():
    return {"ok": True, "sarvam_configured": bool(config.SARVAM_API_KEY)}


DIST = config.BACKEND.parent / "frontend" / "dist"


@app.get("/{path:path}", include_in_schema=False)
def spa(path: str):
    """Serve the built frontend, so a deployment is one process."""
    if path.startswith("api/") or not DIST.exists():
        return JSONResponse({"detail": "Not found"}, status_code=404)
    f = (DIST / path).resolve()
    return FileResponse(f if f.is_file() and f.is_relative_to(DIST.resolve()) else DIST / "index.html")
