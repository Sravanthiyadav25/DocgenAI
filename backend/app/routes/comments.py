import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.deps import get_current_user
from app.models.comment import Comment
from app.models.document import Document
from app.models.document_type import DocumentType
from app.models.user import Role, User
from app.schemas.comment import CommentCreate, CommentOut
from app.schemas.document_type import sections_from_schema

router = APIRouter(tags=["comments"])


async def _get_visible_document(
    document_id: uuid.UUID,
    db: AsyncSession,
    current_user: User,
) -> Document:
    """Fetch a document the user may comment on: its owner or an admin reviewer."""
    document = await db.get(Document, document_id)
    if document is None or (
        document.user_id != current_user.id and current_user.role != Role.admin
    ):
        raise HTTPException(status_code=404, detail="Document not found")
    return document


async def _validate_section_key(
    document: Document,
    section_key: str,
    db: AsyncSession,
) -> None:
    """Raise 422 if the section_key does not exist on the document's schema."""
    document_type = await db.get(DocumentType, document.document_type_id)
    if document_type is None:
        raise HTTPException(status_code=404, detail="Document type not found")
    keys = {s.key for s in sections_from_schema(document_type.section_schema)}
    if section_key not in keys:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown section_key '{section_key}'. Valid keys: {', '.join(sorted(keys))}",
        )


def _comment_out(comment: Comment, user_name: str | None) -> CommentOut:
    out = CommentOut.model_validate(comment)
    out.user_name = user_name
    return out


@router.post(
    "/documents/{document_id}/comments",
    response_model=CommentOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_comment(
    document_id: uuid.UUID,
    payload: CommentCreate,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> CommentOut:
    document = await _get_visible_document(document_id, db, current_user)
    if payload.section_key:
        await _validate_section_key(document, payload.section_key, db)

    comment = Comment(
        document_id=document_id,
        section_key=payload.section_key or None,
        user_id=current_user.id,
        comment_text=payload.comment_text,
    )
    db.add(comment)
    await db.commit()
    await db.refresh(comment)
    return _comment_out(comment, current_user.name)


@router.get(
    "/documents/{document_id}/comments",
    response_model=list[CommentOut],
)
async def list_comments(
    document_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> list[CommentOut]:
    await _get_visible_document(document_id, db, current_user)
    rows = (
        await db.execute(
            select(Comment, User)
            .join(User, Comment.user_id == User.id)
            .where(Comment.document_id == document_id)
            .order_by(Comment.created_at.asc())
        )
    ).all()
    return [_comment_out(comment, user.name) for comment, user in rows]


@router.delete(
    "/documents/{document_id}/comments/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_comment(
    document_id: uuid.UUID,
    comment_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> None:
    await _get_visible_document(document_id, db, current_user)
    comment = await db.get(Comment, comment_id)
    if comment is None or comment.document_id != document_id:
        raise HTTPException(status_code=404, detail="Comment not found")
    await db.delete(comment)
    await db.commit()
