import asyncio
import json
import logging

import jwt
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..core import config
from ..core.db import SessionLocal
from ..models.models import User
from ..models.rooms import Member
from ..services.realtime import Connection, hub
from .social import friend_ids

router = APIRouter()


def _authenticate(token: str) -> tuple[int, str] | None:
    try:
        uid = int(jwt.decode(token, config.JWT_SECRET, ["HS256"])["sub"])
    except Exception:
        return None
    with SessionLocal() as db:
        u = db.get(User, uid)
        return (u.id, u.name) if u else None


def _member_ids(room_id: int, user_id: int) -> list[int]:
    with SessionLocal() as db:
        if not db.get(Member, (room_id, user_id)):
            return []
        return [m.user_id for m in db.query(Member).filter(Member.room_id == room_id)]


def _presence(user_id: int, online: bool) -> None:
    with SessionLocal() as db:
        hub.publish(friend_ids(db, user_id), {"type": "presence", "user_id": user_id, "online": online})


def announce_call(room_id: int) -> None:
    with SessionLocal() as db:
        ids = [m.user_id for m in db.query(Member).filter(Member.room_id == room_id)]
    hub.publish(ids, {"type": "call.roster", "room_id": room_id, "participants": hub.roster(room_id)})


def leave_call(conn: Connection) -> None:
    room_id, conn.call = conn.call, None
    if room_id:
        hub.publish_call(room_id, {"type": "call.left", "room_id": room_id, "peer": conn.id})
        announce_call(room_id)


@router.websocket("/ws")
async def socket(ws: WebSocket):
    await ws.accept()
    try:
        first = json.loads(await asyncio.wait_for(ws.receive_text(), 10))
        who = _authenticate(first.get("token", ""))
    except Exception:
        who = None
    if not who:
        await ws.close(code=4401)
        return
    hub.loop = asyncio.get_running_loop()
    conn = Connection(*who)
    was_online = hub.online(conn.user_id)
    hub.connections[conn.id] = conn
    await ws.send_json({"type": "ready", "peer": conn.id, "ice": config.ICE_SERVERS})
    if not was_online:
        _presence(conn.user_id, True)

    async def sender():
        while True:
            await ws.send_json(await conn.queue.get())

    task = asyncio.create_task(sender())
    try:
        while True:
            raw = await ws.receive_text()
            if len(raw) > 64_000:
                continue
            try:
                _handle(conn, json.loads(raw))
            except (ValueError, TypeError, KeyError):
                logging.getLogger("folio").info("ignored malformed socket message")
    except WebSocketDisconnect:
        pass
    finally:
        task.cancel()
        leave_call(conn)
        hub.connections.pop(conn.id, None)
        if not hub.online(conn.user_id):
            _presence(conn.user_id, False)


def _handle(conn: Connection, msg: dict) -> None:
    kind = msg["type"]
    if kind == "call.join":
        room_id = int(msg["room_id"])
        if not _member_ids(room_id, conn.user_id):
            return
        leave_call(conn)
        if len(hub.participants(room_id)) >= config.MAX_CALL:
            hub.send(conn.id, {"type": "call.full", "room_id": room_id, "max": config.MAX_CALL})
            return
        others = hub.roster(room_id)
        conn.call, conn.muted = room_id, False
        hub.send(conn.id, {"type": "call.joined", "room_id": room_id, "peers": others})  # joiner sends offers
        announce_call(room_id)
    elif kind == "call.leave":
        leave_call(conn)
    elif kind == "call.mute" and conn.call:
        conn.muted = bool(msg["muted"])
        announce_call(conn.call)
    elif kind == "call.signal" and conn.call:
        target = hub.connections.get(msg["to"])
        if target and target.call == conn.call:  # never relay outside the call
            hub.send(target.id, {"type": "call.signal", "from": conn.id, "data": msg["data"]})
    elif kind == "call.hush" and conn.call:
        hub.publish_call(conn.call, {"type": "ai.hush", "room_id": conn.call})
    elif kind == "ping":
        hub.send(conn.id, {"type": "pong"})
