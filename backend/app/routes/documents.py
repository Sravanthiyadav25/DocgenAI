import copy
import logging
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.deps import get_current_admin, get_current_user
from app.models.approval import Approval, ApprovalStatus
from app.models.document import Document, DocumentStatus
from app.models.document_type import DocumentCategory, DocumentType
from app.models.user import Role, User
from app.models.version import DocumentVersion
from app.schemas.document import (
    ApprovalOut,
    ApproveRequest,
    CustomConfirmRequest,
    CustomProposeRequest,
    DocumentDetailOut,
    DocumentGenerateRequest,
    DocumentListItemOut,
    DocumentOut,
    DocumentTypeRef,
    DocumentUpdateRequest,
    RejectRequest,
    ReviewQueueItemOut,
    SectionRegenerateOut,
    SectionRegenerateRequest,
    StructureProposalOut,
    VersionDetailOut,
    VersionListItemOut,
)
from app.schemas.document_type import SectionSchemaItem, sections_from_schema
from app.services.docx_builder import build_document_docx
from app.services.groq_service import GroqServiceError, groq_service
from app.services.pdf_exporter import build_document_pdf

router = APIRouter(prefix="/documents", tags=["documents"])

DOCX_MEDIA_TYPE = (
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
)
PDF_MEDIA_TYPE = "application/pdf"
_UNSAFE_FILENAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def _export_filename(title: str | None, extension: str) -> str:
    base = _UNSAFE_FILENAME.sub("", (title or "").strip()).strip()
    return f"{(base or 'document')[:120]}.{extension}"


_EDIT_BLOCKED_STATUSES = {DocumentStatus.submitted, DocumentStatus.approved}

_APPROVAL_ACTIONS = {
    ApprovalStatus.pending: "submitted",
    ApprovalStatus.approved: "approved",
    ApprovalStatus.rejected: "rejected",
}


def _ensure_editable(document: Document) -> None:
    """Reject edits while a document is under review or approved."""
    if document.status in _EDIT_BLOCKED_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Document cannot be edited while it is {document.status.value}. "
                "It must be a draft to edit."
            ),
        )


async def _get_document_or_404(
    document_id: uuid.UUID,
    db: AsyncSession,
) -> Document:
    document = await db.get(Document, document_id)
    if document is None:
        raise HTTPException(status_code=404, detail="Document not found")
    return document


async def _get_visible_document(
    document_id: uuid.UUID,
    db: AsyncSession,
    current_user: User,
) -> Document:
    """Fetch a document the user may read: its owner or an admin reviewer."""
    document = await _get_document_or_404(document_id, db)
    if document.user_id != current_user.id and current_user.role != Role.admin:
        raise HTTPException(status_code=404, detail="Document not found")
    return document


def _add_approval_event(
    db: AsyncSession,
    document: Document,
    actor: User,
    approval_status: ApprovalStatus,
    remarks: str | None = None,
) -> Approval:
    approval = Approval(
        document_id=document.id,
        reviewer_id=actor.id,
        status=approval_status,
        remarks=remarks,
    )
    db.add(approval)
    return approval


def _clean_field_values(field_values: dict[str, str]) -> dict[str, str]:
    cleaned = {
        key: value.strip()
        for key, value in field_values.items()
        if value and value.strip()
    }
    if not cleaned:
        raise HTTPException(
            status_code=422,
            detail="field_values must contain at least one non-empty value",
        )
    return cleaned


async def _create_generated_document(
    db: AsyncSession,
    current_user: User,
    document_type: DocumentType,
    title: str,
    field_values: dict[str, str],
) -> Document:
    """Generate content for a document type and persist a draft + version v1.

    Shared by the standard and custom generation flows so they never drift.
    """
    try:
        content = await groq_service.generate_content(document_type, field_values)
    except GroqServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    document = Document(
        user_id=current_user.id,
        document_type_id=document_type.id,
        title=title.strip(),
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
    return document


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
    field_values = _clean_field_values(payload.field_values)

    document_type = await db.get(DocumentType, payload.document_type_id)
    if document_type is None:
        raise HTTPException(status_code=404, detail="Document type not found")
    if not document_type.is_system_default and document_type.created_by != current_user.id:
        raise HTTPException(status_code=404, detail="Document type not found")

    document = await _create_generated_document(
        db, current_user, document_type, payload.title, field_values
    )
    return DocumentOut.model_validate(document)


@router.post(
    "/generate/custom/propose",
    response_model=StructureProposalOut,
)
async def propose_custom_document(
    payload: CustomProposeRequest,
    current_user: User = Depends(get_current_user),
) -> StructureProposalOut:
    """Propose a section structure for a freeform document description.

    Preview only — nothing is persisted.
    """
    try:
        sections = await groq_service.propose_structure(
            payload.title, payload.description
        )
    except GroqServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return StructureProposalOut(
        sections=[SectionSchemaItem(**section) for section in sections]
    )


async def _get_or_create_custom_document_type(
    db: AsyncSession,
    current_user: User,
    payload: CustomConfirmRequest,
) -> DocumentType:
    name = payload.title.strip()
    existing = (
        await db.execute(
            select(DocumentType).where(func.lower(DocumentType.name) == name.lower())
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail="A document type with this name already exists. Choose another title.",
        )

    document_type = DocumentType(
        name=name,
        description=payload.description.strip() or None,
        category=DocumentCategory.professional,
        section_schema=[section.model_dump() for section in payload.sections],
        is_system_default=False,
        created_by=current_user.id,
    )
    db.add(document_type)
    await db.flush()
    return document_type


@router.post(
    "/generate/custom/confirm",
    response_model=DocumentOut,
    status_code=status.HTTP_201_CREATED,
)
async def confirm_custom_document(
    payload: CustomConfirmRequest,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> DocumentOut:
    """Confirm a proposed structure and generate the custom document."""
    field_values = _clean_field_values(payload.field_values)
    document_type = await _get_or_create_custom_document_type(db, current_user, payload)
    document = await _create_generated_document(
        db, current_user, document_type, payload.title, field_values
    )
    return DocumentOut.model_validate(document)


@router.get("", response_model=list[DocumentListItemOut])
async def list_documents(
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> list[DocumentListItemOut]:
    rows = (
        await db.execute(
            select(Document, DocumentType)
            .join(DocumentType, Document.document_type_id == DocumentType.id)
            .where(Document.user_id == current_user.id)
            .order_by(Document.created_at.desc())
        )
    ).all()
    items = []
    for document, document_type in rows:
        item = DocumentListItemOut.model_validate(document)
        item.document_type_name = document_type.name
        items.append(item)
    return items


@router.get("/review-queue", response_model=list[ReviewQueueItemOut])
async def review_queue(
    db: AsyncSession = Depends(get_db_session),
    _: User = Depends(get_current_admin),
) -> list[ReviewQueueItemOut]:
    """All documents awaiting review, newest submission first."""
    rows = (
        await db.execute(
            select(Document, DocumentType, User)
            .join(DocumentType, Document.document_type_id == DocumentType.id)
            .join(User, Document.user_id == User.id)
            .where(Document.status == DocumentStatus.submitted)
        )
    ).all()

    document_ids = [document.id for document, _, _ in rows]
    submitted_at_by_document: dict[uuid.UUID, object] = {}
    if document_ids:
        pending_events = (
            await db.execute(
                select(Approval).where(
                    Approval.document_id.in_(document_ids),
                    Approval.status == ApprovalStatus.pending,
                )
            )
        ).scalars().all()
        for event in pending_events:
            previous = submitted_at_by_document.get(event.document_id)
            if previous is None or event.created_at > previous:
                submitted_at_by_document[event.document_id] = event.created_at

    items: list[ReviewQueueItemOut] = []
    for document, document_type, owner in rows:
        item = ReviewQueueItemOut.model_validate(document)
        item.document_type_name = document_type.name
        item.owner_id = owner.id
        item.owner_name = owner.name
        item.owner_email = owner.email
        item.submitted_at = submitted_at_by_document.get(document.id)
        items.append(item)

    items.sort(key=lambda item: item.submitted_at or item.created_at, reverse=True)
    return items


@router.get("/{document_id}", response_model=DocumentDetailOut)
async def get_document(
    document_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> DocumentDetailOut:
    document = await _get_visible_document(document_id, db, current_user)

    document_type = await db.get(DocumentType, document.document_type_id)
    detail = DocumentDetailOut.model_validate(document)
    if document_type is not None:
        detail.document_type = DocumentTypeRef(
            id=document_type.id,
            name=document_type.name,
            category=document_type.category.value,
            sections=sections_from_schema(document_type.section_schema),
        )
    version_count = (
        await db.execute(
            select(DocumentVersion).where(DocumentVersion.document_id == document.id)
        )
    ).scalars().all()
    detail.version_count = len(version_count)
    return detail


@router.post("/{document_id}/submit", response_model=DocumentOut)
async def submit_document(
    document_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> DocumentOut:
    """Submit an owned draft for admin review."""
    document = await _get_owned_document(document_id, db, current_user)
    if document.status != DocumentStatus.draft:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only draft documents can be submitted for review",
        )

    _add_approval_event(db, document, current_user, ApprovalStatus.pending)
    document.status = DocumentStatus.submitted
    await db.commit()
    await db.refresh(document)
    return DocumentOut.model_validate(document)


@router.post("/{document_id}/approve", response_model=DocumentOut)
async def approve_document(
    document_id: uuid.UUID,
    payload: ApproveRequest,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_admin),
) -> DocumentOut:
    """Approve a submitted document. Admins cannot approve their own work."""
    document = await _get_document_or_404(document_id, db)
    if document.user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You cannot approve or reject your own document",
        )
    if document.status != DocumentStatus.submitted:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only submitted documents can be approved",
        )

    _add_approval_event(db, document, current_user, ApprovalStatus.approved, payload.remarks)
    document.status = DocumentStatus.approved
    await db.commit()
    await db.refresh(document)
    return DocumentOut.model_validate(document)


@router.post("/{document_id}/reject", response_model=DocumentOut)
async def reject_document(
    document_id: uuid.UUID,
    payload: RejectRequest,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_admin),
) -> DocumentOut:
    """Reject a submitted document and return it to its owner as a draft."""
    document = await _get_document_or_404(document_id, db)
    if document.user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You cannot approve or reject your own document",
        )
    if document.status != DocumentStatus.submitted:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only submitted documents can be rejected",
        )

    _add_approval_event(db, document, current_user, ApprovalStatus.rejected, payload.remarks)
    document.status = DocumentStatus.draft
    await db.commit()
    await db.refresh(document)
    return DocumentOut.model_validate(document)


@router.get("/{document_id}/approvals", response_model=list[ApprovalOut])
async def list_approvals(
    document_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> list[ApprovalOut]:
    """Full approval history, visible to the owner and admins."""
    document = await _get_visible_document(document_id, db, current_user)
    rows = (
        await db.execute(
            select(Approval, User)
            .join(User, Approval.reviewer_id == User.id)
            .where(Approval.document_id == document.id)
            .order_by(Approval.created_at.asc())
        )
    ).all()
    return [
        ApprovalOut(
            id=approval.id,
            document_id=approval.document_id,
            reviewer_id=approval.reviewer_id,
            reviewer_name=reviewer.name,
            action=_APPROVAL_ACTIONS.get(approval.status, approval.status.value),
            remarks=approval.remarks,
            created_at=approval.created_at,
        )
        for approval, reviewer in rows
    ]


@router.post("/{document_id}/export")
async def export_document(
    document_id: uuid.UUID,
    format: str = Query(default="docx"),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> FileResponse:
    export_format = format.strip().lower()
    if export_format not in {"docx", "pdf"}:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported export format: {format!r}. "
                "Supported formats are 'docx' and 'pdf'."
            ),
        )

    document = await _get_visible_document(document_id, db, current_user)

    document_type = await db.get(DocumentType, document.document_type_id)
    if document_type is None:
        raise HTTPException(status_code=404, detail="Document type not found")

    owner = await db.get(User, document.user_id) or current_user

    if export_format == "docx":
        path = build_document_docx(document, document_type, owner)
        if document.docx_path != str(path.resolve()):
            document.docx_path = str(path.resolve())
            await db.commit()
        return FileResponse(
            path=path,
            media_type=DOCX_MEDIA_TYPE,
            filename=_export_filename(document.title, "docx"),
        )

    try:
        path = build_document_pdf(document, document_type, owner)
    except Exception as exc:  # noqa: BLE001 - export failure must not lose the doc
        logging.getLogger(__name__).exception(
            "Failed to build PDF for document %s", document.id
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate the PDF. Please try again.",
        ) from exc

    if document.pdf_path != str(path.resolve()):
        document.pdf_path = str(path.resolve())
        await db.commit()

    return FileResponse(
        path=path,
        media_type=PDF_MEDIA_TYPE,
        filename=_export_filename(document.title, "pdf"),
    )


async def _get_owned_document(
    document_id: uuid.UUID,
    db: AsyncSession,
    current_user: User,
) -> Document:
    """Fetch a document owned by the current user, or raise 404."""
    document = await db.get(Document, document_id)
    if document is None or document.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Document not found")
    return document


def _content_changed_sections(
    old_content: dict | None, new_content: dict | None
) -> list[str]:
    """Compare two content_json payloads and return section keys that differ."""
    old_sections = (old_content or {}).get("content", {})
    new_sections = (new_content or {}).get("content", {})
    all_keys = set(old_sections.keys()) | set(new_sections.keys())
    return sorted(
        k for k in all_keys if old_sections.get(k) != new_sections.get(k)
    )


@router.put(
    "/{document_id}",
    response_model=DocumentOut,
)
async def update_document(
    document_id: uuid.UUID,
    payload: DocumentUpdateRequest,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> DocumentOut:
    document = await _get_owned_document(document_id, db, current_user)
    _ensure_editable(document)

    new_content = payload.content_json
    if not isinstance(new_content, dict) or not isinstance(
        new_content.get("content"), dict
    ):
        raise HTTPException(
            status_code=422,
            detail="content_json must contain a 'content' key with a dict of section texts",
        )

    bad_keys = [
        key
        for key, value in new_content["content"].items()
        if not isinstance(key, str) or not isinstance(value, str)
    ]
    if bad_keys:
        raise HTTPException(
            status_code=422,
            detail=f"Section keys and texts must be strings. Invalid: {bad_keys[:5]}",
        )

    document.content_json = new_content
    # A previously exported PDF no longer matches the edited content.
    document.pdf_path = None

    max_version = (
        await db.execute(
            select(DocumentVersion.version_number)
            .where(DocumentVersion.document_id == document.id)
            .order_by(DocumentVersion.version_number.desc())
            .limit(1)
        )
    ).scalar_one_or_none() or 0

    db.add(
        DocumentVersion(
            document_id=document.id,
            version_number=max_version + 1,
            content_json=new_content,
            edited_by=current_user.id,
        )
    )

    document_type = await db.get(DocumentType, document.document_type_id)
    if document_type is not None and current_user is not None:
        try:
            path = build_document_docx(document, document_type, current_user)
            document.docx_path = str(path.resolve())
        except Exception:  # noqa: BLE001
            import logging

            logging.getLogger(__name__).exception(
                "Failed to rebuild docx for document %s", document.id
            )

    await db.commit()
    await db.refresh(document)
    return DocumentOut.model_validate(document)


@router.post(
    "/{document_id}/regenerate-section",
    response_model=SectionRegenerateOut,
)
async def regenerate_section(
    document_id: uuid.UUID,
    payload: SectionRegenerateRequest,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> SectionRegenerateOut:
    document = await _get_owned_document(document_id, db, current_user)
    _ensure_editable(document)

    document_type = await db.get(DocumentType, document.document_type_id)
    if document_type is None:
        raise HTTPException(status_code=404, detail="Document type not found")

    section_keys = [s["key"] for s in document_type.section_schema]
    if payload.section_key not in section_keys:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid section_key '{payload.section_key}'. "
            f"Valid keys: {', '.join(section_keys)}",
        )

    content = {}
    if document.content_json and isinstance(document.content_json, dict):
        content = document.content_json.get("content", {})

    current_text = content.get(payload.section_key, "")
    section_title = next(
        (s["title"] for s in document_type.section_schema if s["key"] == payload.section_key),
        payload.section_key,
    )
    other_titles = [
        s["title"] for s in document_type.section_schema if s["key"] != payload.section_key
    ]

    try:
        new_text = await groq_service.regenerate_section(
            current_text=current_text,
            instruction=payload.instruction,
            document_title=document.title,
            section_title=section_title,
            other_section_titles=other_titles,
        )
    except GroqServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    return SectionRegenerateOut(section_key=payload.section_key, text=new_text)


@router.get(
    "/{document_id}/versions",
    response_model=list[VersionListItemOut],
)
async def list_versions(
    document_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> list[VersionListItemOut]:
    document = await _get_owned_document(document_id, db, current_user)

    versions = (
        await db.execute(
            select(DocumentVersion)
            .where(DocumentVersion.document_id == document.id)
            .order_by(DocumentVersion.version_number.desc())
        )
    ).scalars().all()

    result: list[VersionListItemOut] = []
    prev_content: dict | None = None
    for version in reversed(versions):
        # The oldest version is the baseline: nothing changed "before" it, so
        # reporting every section as changed would be misleading.
        changed = (
            []
            if prev_content is None
            else _content_changed_sections(prev_content, version.content_json)
        )
        result.append(
            VersionListItemOut(
                id=version.id,
                version_number=version.version_number,
                edited_by=version.edited_by,
                changed_sections=changed,
                created_at=version.created_at,
            )
        )
        prev_content = version.content_json

    result.reverse()
    return result


@router.get(
    "/{document_id}/versions/{version_number}",
    response_model=VersionDetailOut,
)
async def get_version(
    document_id: uuid.UUID,
    version_number: int,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> VersionDetailOut:
    await _get_owned_document(document_id, db, current_user)

    version = (
        await db.execute(
            select(DocumentVersion).where(
                DocumentVersion.document_id == document_id,
                DocumentVersion.version_number == version_number,
            )
        )
    ).scalar_one_or_none()

    if version is None:
        raise HTTPException(status_code=404, detail="Version not found")

    return VersionDetailOut.model_validate(version)


@router.post(
    "/{document_id}/versions/{version_number}/restore",
    response_model=DocumentOut,
)
async def restore_document_version(
    document_id: uuid.UUID,
    version_number: int,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> DocumentOut:
    document = await _get_owned_document(document_id, db, current_user)
    _ensure_editable(document)

    version = (
        await db.execute(
            select(DocumentVersion).where(
                DocumentVersion.document_id == document.id,
                DocumentVersion.version_number == version_number,
            )
        )
    ).scalar_one_or_none()

    if version is None:
        raise HTTPException(status_code=404, detail="Version not found")

    content = copy.deepcopy(version.content_json)
    max_version = await db.scalar(
        select(func.max(DocumentVersion.version_number)).where(
            DocumentVersion.document_id == document.id
        )
    )

    document.content_json = content
    document.docx_path = None
    document.pdf_path = None
    db.add(
        DocumentVersion(
            document_id=document.id,
            version_number=(max_version or 0) + 1,
            content_json=copy.deepcopy(content),
            edited_by=current_user.id,
        )
    )

    await db.commit()
    await db.refresh(document)
    return DocumentOut.model_validate(document)
