import uuid
from dataclasses import dataclass

from fastapi import WebSocket


@dataclass(eq=False)
class ClientInfo:
    # eq=False keeps the default identity-based __eq__/__hash__, which is
    # required because rooms are sets and identity is the right identity here.
    websocket: WebSocket
    user_id: uuid.UUID
    user_name: str


class ConnectionManager:
    """In-memory presence tracking per document.

    Deliberately stores ONLY identity metadata (no cursor, no content) so the
    WebSocket layer carries presence information and nothing else.
    """

    def __init__(self) -> None:
        self._rooms: dict[uuid.UUID, set[ClientInfo]] = {}

    async def connect(self, document_id: uuid.UUID, client: ClientInfo) -> None:
        self._rooms.setdefault(document_id, set()).add(client)
        await self.broadcast_presence(document_id)

    async def disconnect(self, document_id: uuid.UUID, client: ClientInfo) -> None:
        room = self._rooms.get(document_id)
        if room is None:
            return
        room.discard(client)
        if not room:
            self._rooms.pop(document_id, None)
        await self.broadcast_presence(document_id)

    def _presence_payload(self, document_id: uuid.UUID) -> dict:
        room = self._rooms.get(document_id, set())
        return {
            "type": "presence",
            "count": len(room),
            "viewers": [
                {"user_id": str(c.user_id), "user_name": c.user_name}
                for c in sorted(room, key=lambda c: c.user_name)
            ],
        }

    async def broadcast_presence(self, document_id: uuid.UUID) -> None:
        room = self._rooms.get(document_id)
        if not room:
            return
        payload = self._presence_payload(document_id)
        for client in list(room):
            try:
                await client.websocket.send_json(payload)
            except Exception:  # noqa: BLE001 - a dead socket must not break the room
                await self.disconnect(document_id, client)


connection_manager = ConnectionManager()