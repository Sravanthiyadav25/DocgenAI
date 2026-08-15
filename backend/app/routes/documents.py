import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.deps import get_current_user
from app.models.document import Document, DocumentStatus
from app.models.document_type import DocumentType
from app.models.user import User
from app.models.version import DocumentVersion
from app.schemas.document import DocumentGenerateRequest, DocumentOut
from app.services.docx_builder import build_document_docx
from app.services.groq_service import GroqServiceError, groq_service

router = APIRouter(prefix="/documents", tags=["documents"])

DOCX_MEDIA_TYPE = (
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
)


@router.post(
    "/generate",
    response_model=DocumentOut,
    status_code=status.HTTP_201_CREATED,
)
async def generate_document(
    payload: DocumentGenerateRequest,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> DocumentOut:
    field_values = {
        key: value.strip()
        for key, value in payload.field_values.items()
        if value and value.strip()
    }
    if not field_values:
        raise HTTPException(
            status_code=422,
            detail="field_values must contain at least one non-empty value",
        )

    document_type = await db.get(DocumentType, payload.document_type_id)
    if document_type is None:
        raise HTTPException(status_code=404, detail="Document type not found")
    if not document_type.is_system_default and document_type.created_by != current_user.id:
        raise HTTPException(status_code=404, detail="Document type not found")

    try:
        content = await groq_service.generate_content(document_type, field_values)
    except GroqServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    document = Document(
        user_id=current_user.id,
        document_type_id=document_type.id,
        title=payload.title.strip(),
        status=DocumentStatus.draft,
        content_json={"content": content},
    )
    db.add(document)
    await db.flush()

    db.add(
        DocumentVersion(
            document_id=document.id,
            version_number=1,
            content_json={"content": content},
            edited_by=current_user.id,
        )
    )

    try:
        path = build_document_docx(document, document_type, current_user)
        document.docx_path = str(path.resolve())
    except Exception:  # noqa: BLE001 - docx failure must not lose the generation
        import logging

        logging.getLogger(__name__).exception(
            "Failed to build docx for document %s", document.id
        )

    await db.commit()
    await db.refresh(document)
    return DocumentOut.model_validate(document)


@router.post("/{document_id}/export")
async def export_document(
    document_id: uuid.UUID,
    format: str = Query(default="docx"),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> FileResponse:
    if format != "docx":
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported export format: {format!r}. Only 'docx' is supported.",
        )

    document = await db.get(Document, document_id)
    if document is None or document.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Document not found")

    document_type = await db.get(DocumentType, document.document_type_id)
    if document_type is None:
        raise HTTPException(status_code=404, detail="Document type not found")

    path = build_document_docx(document, document_type, current_user)
    if document.docx_path != str(path.resolve()):
        document.docx_path = str(path.resolve())
        await db.commit()

    return FileResponse(
        path=path,
        media_type=DOCX_MEDIA_TYPE,
        filename=f"{document.title.strip() or 'document'}.docx",
    )
