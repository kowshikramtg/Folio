"""In-process presence, event delivery and call membership (single server process)."""
import asyncio
import uuid


class Connection:
    def __init__(self, user_id: int, name: str):
        self.id = uuid.uuid4().hex[:12]
        self.user_id, self.name = user_id, name
        self.queue: asyncio.Queue = asyncio.Queue(maxsize=500)
        self.call: int | None = None
        self.muted = False


class Hub:
    def __init__(self):
        self.connections: dict[str, Connection] = {}
        self.loop: asyncio.AbstractEventLoop | None = None

    def online(self, user_id: int) -> bool:
        return any(c.user_id == user_id for c in list(self.connections.values()))

    def _put(self, conn: Connection, event: dict) -> None:
        if not conn.queue.full():
            conn.queue.put_nowait(event)

    def publish(self, user_ids, event: dict) -> None:
        """Safe to call from sync request handlers running in worker threads."""
        if not self.loop:
            return
        ids = set(user_ids)
        for c in list(self.connections.values()):
            if c.user_id in ids:
                self.loop.call_soon_threadsafe(self._put, c, event)

    def send(self, conn_id: str, event: dict) -> None:
        c = self.connections.get(conn_id)
        if c and self.loop:
            self.loop.call_soon_threadsafe(self._put, c, event)

    def participants(self, room_id: int) -> list[Connection]:
        return [c for c in list(self.connections.values()) if c.call == room_id]

    def roster(self, room_id: int) -> list[dict]:
        return [{"peer": c.id, "user_id": c.user_id, "name": c.name, "muted": c.muted}
                for c in self.participants(room_id)]

    def publish_call(self, room_id: int, event: dict) -> None:
        for c in self.participants(room_id):
            self.send(c.id, event)


hub = Hub()
