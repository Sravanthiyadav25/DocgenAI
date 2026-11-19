import asyncio
import re
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.deps import get_current_user
from app.models.document import Document
from app.models.document_type import DocumentType
from app.models.scan import Scan
from app.models.user import User
from app.schemas.document_type import sections_from_schema
from app.schemas.scan import ScanOut
from app.services.groq_service import GroqServiceError, groq_service
from app.services.scanner_service import build_scan_result, score_structure
from app.services.text_extraction import TextExtractionError, extract_text

router = APIRouter(prefix="/scans", tags=["scans"])

MAX_FILE_SIZE = 10 * 1024 * 1024
_UNSAFE_FILENAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def _safe_filename(value: str | None) -> str:
    cleaned = _UNSAFE_FILENAME.sub("", value or "").strip()
    return (cleaned or "scan")[:500]


async def _read_upload(file: UploadFile) -> bytes:
    data = await file.read(MAX_FILE_SIZE + 1)
    if len(data) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="File must be 10 MB or smaller.",
        )
    if not data:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="File is empty.",
        )
    return data


async def _target_sections(
    db: AsyncSession,
    current_user: User,
    document_type_id: uuid.UUID | None,
    document_id: uuid.UUID | None,
) -> tuple[list[dict], uuid.UUID | None, uuid.UUID | None, str]:
    if (document_type_id is None) == (document_id is None):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide exactly one of document_type_id or document_id.",
        )

    if document_type_id is not None:
        document_type = await db.get(DocumentType, document_type_id)
        if document_type is None or (
            not document_type.is_system_default
            and document_type.created_by != current_user.id
        ):
            raise HTTPException(status_code=404, detail="Document type not found")
        sections = sections_from_schema(document_type.section_schema)
        return (
            [section.model_dump() for section in sections],
            document_type.id,
            None,
            document_type.name,
        )

    document = await db.get(Document, document_id)
    if document is None or document.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Document not found")
    document_type = await db.get(DocumentType, document.document_type_id)
    if document_type is None:
        raise HTTPException(status_code=404, detail="Document type not found")
    sections = sections_from_schema(document_type.section_schema)
    return (
        [section.model_dump() for section in sections],
        None,
        document.id,
        document.title,
    )


@router.post("", response_model=ScanOut, status_code=status.HTTP_201_CREATED)
async def create_scan(
    file: UploadFile = File(...),
    document_type_id: uuid.UUID | None = Form(default=None),
    document_id: uuid.UUID | None = Form(default=None),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> ScanOut:
    sections, target_type_id, target_document_id, label = await _target_sections(
        db, current_user, document_type_id, document_id
    )
    data = await _read_upload(file)

    try:
        extracted = await asyncio.to_thread(
            extract_text, data, file.filename or "scan", file.content_type or ""
        )
    except TextExtractionError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc

    structure = score_structure(extracted, sections)
    try:
        quality = await groq_service.score_document(
            extracted_text=extracted.text,
            expected_sections=sections,
            document_label=label,
        )
    except GroqServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    final_score, breakdown, feedback = build_scan_result(structure, quality, extracted)
    scan = Scan(
        user_id=current_user.id,
        document_type_id=target_type_id,
        document_id=target_document_id,
        filename=_safe_filename(file.filename),
        score=final_score,
        breakdown=breakdown,
        feedback=feedback,
    )
    db.add(scan)
    await db.commit()
    await db.refresh(scan)
    return ScanOut.model_validate(scan)


@router.get("", response_model=list[ScanOut])
async def list_scans(
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> list[ScanOut]:
    rows = (
        await db.scalars(
            select(Scan)
            .where(Scan.user_id == current_user.id)
            .order_by(Scan.created_at.desc())
        )
    ).all()
    return [ScanOut.model_validate(scan) for scan in rows]


@router.get("/{scan_id}", response_model=ScanOut)
async def get_scan(
    scan_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> ScanOut:
    scan = await db.get(Scan, scan_id)
    if scan is None or scan.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Scan not found")
    return ScanOut.model_validate(scan)
