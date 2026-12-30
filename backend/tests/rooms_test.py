"""Study Rooms: friends, membership, sharing, access control, sockets and room AI.
Runs in-process against a throwaway database, with REAL Sarvam calls.
Usage (from backend/): python tests/rooms_test.py [--no-ai]"""
import os
import sys
import tempfile
import time

tmp = tempfile.mkdtemp(prefix="folio-test-")
os.environ["FOLIO_DATA"] = tmp
os.environ["DATABASE_URL"] = f"sqlite:///{tmp}/test.db".replace("\\", "/")
sys.path.insert(0, ".")

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

c = TestClient(app)
failed = []


def check(name, cond, info=""):
    print("PASS" if cond else "FAIL", name, "" if cond else str(info)[:400])
    if not cond:
        failed.append(name)


def user(name):
    r = c.post("/api/auth/register", json={"email": f"{name}@folio.test", "password": "folio-test-pw", "name": name.title()}).json()
    h = {"Authorization": f"Bearer {r['token']}"}
    return h, r["token"], c.get("/api/social/search", params={"q": f"{name}@folio.test"}, headers=h)


def call(h, method, url, **kw):
    return c.request(method, "/api" + url, headers=h, **kw)


def recv_until(ws, kind, tries=40):
    for _ in range(tries):
        e = ws.receive_json()
        if e["type"] == kind:
            return e
    raise AssertionError(f"no {kind} event")


with c:
    a, ta, _ = user("asha")
    b, tb, _ = user("bharat")
    x, tx, _ = user("outsider")
    bid = call(a, "GET", "/social/search", params={"q": "bharat@folio.test"}).json()[0]["id"]
    found = call(b, "GET", "/social/search", params={"q": "Ash"}).json()
    aid = found[0]["id"]
    check("search hides full email", "asha@folio.test" not in str(found), found)

    # ---- friends and private chat
    check("cannot DM a stranger", call(a, "POST", f"/social/dm/{bid}", json={"body": "hi"}).status_code == 404)
    call(a, "POST", f"/social/friends/{bid}")
    check("request shows as incoming", len(call(b, "GET", "/social/friends").json()["incoming"]) == 1)
    check("sender cannot self-accept", call(a, "POST", f"/social/friends/{bid}").json()["accepted"] is False)
    check("accept", call(b, "POST", f"/social/friends/{aid}").json()["accepted"] is True)

    with c.websocket_connect("/api/ws") as wa:
        wa.send_json({"token": ta})
        ready = wa.receive_json()
        check("socket ready", ready["type"] == "ready" and ready["ice"], ready)
        with c.websocket_connect("/api/ws") as wb:
            wb.send_json({"token": tb})
            wb.receive_json()
            check("presence online", recv_until(wa, "presence")["online"] is True)
            call(a, "POST", f"/social/dm/{bid}", json={"body": "Hello Bharat"})
            check("DM delivered live", recv_until(wb, "dm")["message"]["body"] == "Hello Bharat")
            check("DM unread count", call(b, "GET", "/social/friends").json()["friends"][0]["unread"] == 1)
            call(b, "GET", f"/social/dm/{aid}")
            check("unread clears on open", call(b, "GET", "/social/friends").json()["friends"][0]["unread"] == 0)

            # ---- rooms
            room = call(a, "POST", "/rooms", json={"name": "Fraud study"}).json()["id"]
            code = call(a, "GET", f"/rooms/{room}").json()["code"]
            check("non-member gets 404", call(x, "GET", f"/rooms/{room}").status_code == 404)
            check("wrong code rejected", call(b, "POST", "/rooms/join", json={"code": "ZZZZZZZZ"}).status_code == 404)
            check("join by code", call(b, "POST", "/rooms/join", json={"code": code.lower()}).json().get("id") == room)
            call(a, "POST", f"/rooms/{room}/messages", json={"body": "Welcome to the room"})
            check("room message delivered live", recv_until(wb, "room.message")["message"]["body"] == "Welcome to the room")
            check("outsider cannot post", call(x, "POST", f"/rooms/{room}/messages", json={"body": "x"}).status_code == 404)
            check("member cannot change roles", call(b, "PATCH", f"/rooms/{room}/members/{aid}", json={"can_share": False}).status_code == 403)

            # ---- voice call signalling stays inside the call
            wa.send_json({"type": "call.join", "room_id": room})
            joined = recv_until(wa, "call.joined")
            wb.send_json({"type": "call.join", "room_id": room})
            jb = recv_until(wb, "call.joined")
            check("second joiner sees first", [p["peer"] for p in jb["peers"]] == [ready["peer"]] and joined["peers"] == [], jb)
            wb.send_json({"type": "call.signal", "to": ready["peer"], "data": {"sdp": "offer"}})
            check("signal relayed", recv_until(wa, "call.signal")["data"] == {"sdp": "offer"})
            with c.websocket_connect("/api/ws") as wx:
                wx.send_json({"token": tx})
                wx.receive_json()
                wx.send_json({"type": "call.join", "room_id": room})
                wx.send_json({"type": "ping"})
                check("outsider cannot join the call", wx.receive_json()["type"] == "pong")
            wa.send_json({"type": "call.mute", "muted": True})
            for _ in range(20):
                roster = recv_until(wb, "call.roster")["participants"]
                if any(p["muted"] for p in roster):
                    break
            check("mute state shared", any(p["muted"] for p in roster), roster)
            wa.send_json({"type": "call.leave"})
            check("leave call announced", recv_until(wb, "call.left")["peer"] == ready["peer"])

    with c.websocket_connect("/api/ws") as bad:
        bad.send_json({"token": "nonsense"})
        try:
            bad.receive_json()
            check("bad token closes socket", False)
        except Exception:
            check("bad token closes socket", True)

    # ---- sharing
    text_a = ("Mule accounts\n\nA mule account is a bank account used to receive and forward stolen money for fraudsters, "
              "which hides the final beneficiary from investigators.\n\nLayering moves funds rapidly through several "
              "mule accounts so that tracing takes longer than withdrawing the cash.\n")
    secret = "Private diary\n\nAsha's secret pass phrase for the garden shed is purple-walrus-42 and nobody else knows it.\n"

    def upload(h, name, body):
        d = call(h, "POST", "/documents", files={"file": (name, body.encode(), "text/plain")}).json()
        for _ in range(60):
            cur = call(h, "GET", f"/documents/{d['id']}").json()
            if cur["status"] != "processing" and cur["indexed"]:
                return cur
            time.sleep(1)
        return cur

    doc = upload(a, "mules.txt", text_a)
    private = upload(a, "diary.txt", secret)
    check("cannot share someone else's document", call(b, "POST", f"/rooms/{room}/shares", json={"document_id": doc["id"]}).status_code == 404)
    share = call(a, "POST", f"/rooms/{room}/shares", json={"document_id": doc["id"]}).json()
    seen = call(b, "GET", f"/rooms/{room}/shares/{share['id']}").json()
    check("member previews shared document", len(seen.get("paragraphs", [])) >= 2, seen)
    check("member downloads shared file", call(b, "GET", f"/rooms/{room}/shares/{share['id']}/file").status_code == 200)
    check("library stays private", call(b, "GET", f"/documents/{doc['id']}").status_code == 404)
    check("outsider cannot preview", call(x, "GET", f"/rooms/{room}/shares/{share['id']}").status_code == 404)
    pid = seen["paragraphs"][1]["id"]
    m = call(b, "POST", f"/rooms/{room}/messages", json={"body": "What about this?", "passage": {"share_id": share["id"], "paragraph_id": pid}}).json()
    check("discuss a paragraph", m["extra"]["passage"]["paragraph"] == seen["paragraphs"][1]["number"], m)
    foreign = private["paragraphs"][0]["id"]
    check("cannot reference unshared paragraph", call(b, "POST", f"/rooms/{room}/messages", json={"body": "x", "passage": {"share_id": share["id"], "paragraph_id": foreign}}).status_code == 422)
    note = call(b, "POST", "/notes", json={"title": "Bharat on layering", "body": "Layering means hopping money across accounts quickly.\n\nBanks can flag rapid in-and-out transfers as a warning sign."}).json()
    nshare = call(b, "POST", f"/rooms/{room}/shares", json={"note_id": note["id"]}).json()
    check("shared note readable", "hopping" in call(a, "GET", f"/rooms/{room}/shares/{nshare['id']}").json()["body"])
    check("shared note is read-only for others", call(a, "PUT", f"/notes/{note['id']}", json={"title": "x", "body": "y"}).status_code == 404)
    res = call(b, "GET", f"/rooms/{room}/search", params={"q": "layering"}).json()
    check("search finds resources", len(res["resources"]) >= 2, res)
    check("search does not reach private files", not call(b, "GET", f"/rooms/{room}/search", params={"q": "walrus"}).json()["resources"])

    wav = None
    if "--no-ai" not in sys.argv:
        import base64

        from app.services.sarvam import speech
        wav = base64.b64decode(speech.synthesize("Let us discuss layering tonight.", "en-IN"))
        vm = call(a, "POST", f"/rooms/{room}/voice", files={"file": ("v.wav", wav, "audio/wav")}).json()
        check("voice message transcribed", vm.get("audio") and "layering" in vm["body"].lower(), vm)
        check("member plays voice message", call(b, "GET", f"/rooms/{room}/audio/{vm['id']}").status_code == 200)
        check("outsider cannot play it", call(x, "GET", f"/rooms/{room}/audio/{vm['id']}").status_code == 404)

    if "--no-ai" not in sys.argv and os.path.exists("app/api/room_ai.py"):
        exec(open("tests/room_ai_checks.py", encoding="utf8").read())

    # ---- leaving revokes access
    call(b, "DELETE", f"/rooms/{room}/members/{bid}")
    check("leaver loses access", call(b, "GET", f"/rooms/{room}").status_code == 404)
    left = call(a, "GET", f"/rooms/{room}").json()
    check("leaver's shares are removed", all(s["owner_id"] != bid for s in left["shares"]), left["shares"])
    call(a, "DELETE", f"/documents/{doc['id']}")
    check("deleting a document unshares it", call(a, "GET", f"/rooms/{room}").json()["shares"] == [])

print("FAILED:", failed)
