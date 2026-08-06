import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.deps import get_current_admin, get_current_user
from app.models.document_type import DocumentCategory, DocumentType
from app.models.user import User
from app.schemas.document_type import (
    DocumentTypeCreate,
    DocumentTypeOut,
    sections_from_schema,
)

router = APIRouter(prefix="/document-types", tags=["document-types"])


def _to_out(dt: DocumentType) -> DocumentTypeOut:
    return DocumentTypeOut(
        id=dt.id,
        name=dt.name,
        description=dt.description,
        category=dt.category.value,
        sections=sections_from_schema(dt.section_schema),
        is_system_default=dt.is_system_default,
        created_by=dt.created_by,
        created_at=dt.created_at,
    )


@router.get("", response_model=list[DocumentTypeOut])
async def list_document_types(
    category: DocumentCategory | None = Query(default=None),
    search: str | None = Query(default=None, max_length=100),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> list[DocumentTypeOut]:
    stmt = select(DocumentType).where(
        or_(
            DocumentType.is_system_default.is_(True),
            DocumentType.created_by == current_user.id,
        )
    )
    if category is not None:
        stmt = stmt.where(DocumentType.category == category)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(DocumentType.name.ilike(pattern), DocumentType.description.ilike(pattern))
        )
    stmt = stmt.order_by(DocumentType.category, DocumentType.name)
    result = await db.scalars(stmt)
    return [_to_out(dt) for dt in result]


@router.get("/{document_type_id}", response_model=DocumentTypeOut)
async def get_document_type(
    document_type_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> DocumentTypeOut:
    dt = await db.get(DocumentType, document_type_id)
    if dt is None:
        raise HTTPException(status_code=404, detail="Document type not found")
    if not dt.is_system_default and dt.created_by != current_user.id:
        raise HTTPException(status_code=404, detail="Document type not found")
    return _to_out(dt)


@router.post(
    "",
    response_model=DocumentTypeOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_document_type(
    payload: DocumentTypeCreate,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_admin),
) -> DocumentTypeOut:
    existing = await db.scalar(select(DocumentType).where(DocumentType.name == payload.name))
    if existing is not None:
        raise HTTPException(status_code=409, detail="A document type with this name already exists")

    keys = [s.key for s in payload.sections]
    if len(keys) != len(set(keys)):
        raise HTTPException(status_code=422, detail="Section keys must be unique")

    dt = DocumentType(
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        category=payload.category,
        section_schema=[s.model_dump() for s in payload.sections],
        is_system_default=True,
        created_by=current_user.id,
    )
    db.add(dt)
    await db.commit()
    await db.refresh(dt)
    return _to_out(dt)
