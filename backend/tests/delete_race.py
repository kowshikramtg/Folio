"""Deleting a document while it is still being processed or indexed must always succeed.
Usage (from backend/): python tests/delete_race.py"""
import os
import sys
import tempfile
import time

tmp = tempfile.mkdtemp(prefix="folio-race-")
os.environ["FOLIO_DATA"] = tmp
os.environ["DATABASE_URL"] = f"sqlite:///{tmp}/test.db".replace("\\", "/")
sys.path.insert(0, ".")

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

text = "\n\n".join(f"Paragraph {i} describes how funds move between accounts during layering and why tracing is slow." for i in range(80))
with TestClient(app) as c:
    t = c.post("/api/auth/register", json={"email": "race@folio.test", "password": "folio-test-pw", "name": "Race"}).json()["token"]
    h = {"Authorization": f"Bearer {t}"}
    codes = []
    for delay in (0, 0.05, 0.3, 0.8, 1.5):
        d = c.post("/api/documents", headers=h, files={"file": ("a.txt", text.encode(), "text/plain")}).json()
        time.sleep(delay)
        codes.append(c.delete(f"/api/documents/{d['id']}", headers=h).status_code)
    time.sleep(6)  # let background threads finish against the deleted rows
    print("delete statuses:", codes, "left behind:", os.listdir(f"{tmp}/documents"))
    print("FAILED:", [] if codes == [204] * 5 and not os.listdir(f"{tmp}/documents") else ["delete race"])
