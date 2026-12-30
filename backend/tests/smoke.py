"""End-to-end smoke test against a running backend with REAL Sarvam calls.
Usage: python tests/smoke.py [base_url] [pdf]"""
import base64
import sys
import time
import uuid

import fitz
import httpx

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000") + "/api"
PDF = sys.argv[2] if len(sys.argv) > 2 else "../sample_paper.pdf"
c = httpx.Client(base_url=BASE, timeout=200)
failed = []


def check(name, method, url, expect=200, **kw):
    t = time.time()
    r = c.request(method, url, **kw)
    ok = r.status_code == expect
    print(f"{'PASS' if ok else 'FAIL'} {name} [{r.status_code} {time.time() - t:.1f}s]", "" if ok else r.text[:400])
    if not ok:
        failed.append(name)
    return r.json() if ok and r.content and "json" in r.headers.get("content-type", "") else None


email = f"smoke-{uuid.uuid4().hex[:8]}@example.com"
tok = check("register", "POST", "/auth/register", json={"email": email, "password": "secret12", "name": "Smoke"})
c.headers["Authorization"] = f"Bearer {tok['token']}"
sub = check("subject", "POST", "/subjects", json={"name": "Security"})
doc = check("upload", "POST", "/documents", files={"file": ("paper.pdf", open(PDF, "rb"), "application/pdf")},
            data={"subject_ids": str(sub["id"])})
for _ in range(150):
    d = c.get(f"/documents/{doc['id']}").json()
    if d["status"] != "processing" and (d["indexed"] or "failed" in d["status_detail"]):
        break
    time.sleep(1)
print("status", d["status"], "indexed", d["indexed"], "paras", len(d["paragraphs"]), d["status_detail"])
paras = [p for p in d["paragraphs"] if p["kind"] == "text" and len(p["text"].split()) > 30]
for p in d["paragraphs"][:14]:
    print("   ", p["number"], p["page"], p["kind"], p["text"][:70])
seen = [{"paragraph_id": p["id"], "seconds": 30} for p in paras[:6]]
check("progress", "POST", f"/documents/{doc['id']}/progress", json={"page": 1, "seen": seen})
check("quick scroll is not read", "POST", f"/documents/{doc['id']}/progress",
      json={"page": 2, "seen": [{"paragraph_id": paras[20]["id"], "seconds": 0.5}]})
a = check("ask", "POST", "/ai/ask", json={"question": "How are mule accounts or money flows detected here?",
          "document_id": doc["id"], "paragraph_id": paras[2]["id"], "page": paras[2]["page"]})
print("   ", a["answer"][:600], "\n    cited", [(s["ref"], s["status"]) for s in a["sources"]], "ahead", len(a["ahead"]))
a = check("ask kannada", "POST", "/ai/ask", json={"question": "Explain this simply.", "document_id": doc["id"],
          "selection": paras[1]["text"][:600], "paragraph_id": paras[1]["id"], "language": "kn-IN"})
print("   ", a["answer"][:200])
n = check("note", "POST", "/notes", json={"title": "Smoke note", "body": "Graph analysis finds mule accounts.",
          "refs": [{"document_id": doc["id"], "paragraph_id": paras[0]["id"], "quote": paras[0]["text"][:100]}]})
print("    note indexed", n["indexed"])
check("note search", "GET", "/notes?q=mule")
rel = check("related", "GET", "/notes/related?q=money+laundering+graph")
print("   ", [(s["type"], s["status"], s.get("score")) for s in rel])
sp = check("speak", "POST", "/speech/speak", json={"text": "What is a mule account?", "language": "en-IN"})
tr = check("transcribe", "POST", "/speech/transcribe",
           files={"file": ("a.wav", base64.b64decode(sp["audio"]), "audio/mpeg")})
print("    heard:", tr and tr["transcript"])
check("translate", "POST", "/ai/translate", json={"text": "Money moves quickly.", "target": "kn-IN"})
qs = check("quiz generate", "POST", "/checks/generate", json={"count": 2})
print("   ", qs[0]["prompt"])
ev = check("quiz evaluate", "POST", f"/checks/{qs[0]['id']}/answer", json={"answer": "I think it uses rules only."})
f = ev["feedback"]
print("   ", f["conceptual"], f["accuracy"], f["completeness"], f["verdict"][:200], len(f["evidence"]))
for kind in ("concept_map", "flowchart", "comparison"):
    v = check("visual " + kind, "POST", "/visuals", json={"document_id": doc["id"], "type": kind, "page": 1})
pix = fitz.open(PDF)[0].get_pixmap(dpi=60)
fg = check("figure", "POST", "/ai/figure", json={"document_id": doc["id"], "page": 1,
           "image": "data:image/png;base64," + base64.b64encode(pix.tobytes("png")).decode()})
print("   ", fg["answer"][:200])
check("isolation", "GET", "/documents/999999", expect=404)

img = fitz.open(PDF)[0].get_pixmap(dpi=110).tobytes("png")  # a "scan": no text layer
scan = check("upload scan", "POST", "/documents", files={"file": ("scan.png", img, "image/png")})
for _ in range(90):
    d = c.get(f"/documents/{scan['id']}").json()
    if d["status"] != "processing":
        break
    time.sleep(2)
print("    OCR pages", d["ocr_pages"], "paras", len(d["paragraphs"]), d["status"], d["status_detail"])
check("delete", "DELETE", f"/documents/{scan['id']}", expect=204)
print("FAILED:", failed)
