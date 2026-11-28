import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.database import async_session_factory
from app.core.security import InvalidTokenError, decode_token
from app.models.document import Document
from app.models.user import User
from app.routes import auth, comments, dashboard, document_types, documents, scans, users
from app.services.groq_service import groq_service
from app.websocket.connection_manager import ClientInfo, connection_manager


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    yield
    await groq_service.aclose()


app = FastAPI(
    title="DocuMind AI",
    description="AI document generation platform",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_URL, "http://localhost", "http://127.0.0.1"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(dashboard.router)
app.include_router(document_types.router)
app.include_router(documents.router)
app.include_router(scans.router)
app.include_router(comments.router)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


async def _ws_user(token: str | None) -> tuple[User, uuid.UUID]:
    """Resolve the authenticated user + document id, or raise ValueError."""
    if not token:
        raise ValueError("Not authenticated")
    payload = decode_token(token, expected_type="access")
    user_id = uuid.UUID(payload["sub"])
    async with async_session_factory() as db:
        user = await db.get(User, user_id)
        if user is None:
            raise ValueError("User no longer exists")
        return user, user_id


async def _ws_document_owner(document_id: uuid.UUID, user: User) -> None:
    """Raise ValueError unless the user owns the document."""
    async with async_session_factory() as db:
        document = await db.get(Document, document_id)
        if document is None or document.user_id != user.id:
            raise ValueError("Document not found")


@app.websocket("/ws/documents/{document_id}")
async def ws_document_presence(
    websocket: WebSocket,
    document_id: uuid.UUID,
    token: str | None = Query(default=None),
) -> None:
    """Presence-only WebSocket for a document room.

    Carries NO document content, edits, or cursor positions. Clients may send
    arbitrary messages; they are deliberately ignored.
    """
    try:
        user, _ = await _ws_user(token)
        await _ws_document_owner(document_id, user)
    except (ValueError, InvalidTokenError, KeyError):
        await websocket.close(code=4401)
        return

    await websocket.accept()
    client = ClientInfo(websocket=websocket, user_id=user.id, user_name=user.name)
    await connection_manager.connect(document_id, client)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        await connection_manager.disconnect(document_id, client)