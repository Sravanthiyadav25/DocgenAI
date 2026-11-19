import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.document_type import SectionSchemaItem


class DocumentGenerateRequest(BaseModel):
    document_type_id: uuid.UUID
    title: str = Field(min_length=1, max_length=300)
    field_values: dict[str, str] = Field(default_factory=dict)


class CustomProposeRequest(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    description: str = Field(min_length=1, max_length=4000)

    @field_validator("title", "description", mode="before")
    @classmethod
    def _strip_blanks(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class StructureProposalOut(BaseModel):
    sections: list[SectionSchemaItem]


class CustomConfirmRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)
    sections: list[SectionSchemaItem] = Field(min_length=1)
    field_values: dict[str, str] = Field(default_factory=dict)


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    document_type_id: uuid.UUID
    title: str
    status: str
    content_json: dict | None = None
    docx_path: str | None = None
    pdf_path: str | None = None
    created_at: datetime
    updated_at: datetime


class DocumentListItemOut(DocumentOut):
    document_type_name: str | None = None


class DocumentTypeRef(BaseModel):
    id: uuid.UUID
    name: str
    category: str
    sections: list[SectionSchemaItem]


class DocumentDetailOut(DocumentOut):
    document_type: DocumentTypeRef | None = None
    version_count: int | None = None


class DocumentUpdateRequest(BaseModel):
    content_json: dict = Field(..., description='{"content": {"key": "text", ...}}')


class SectionRegenerateRequest(BaseModel):
    section_key: str = Field(min_length=1, max_length=100)
    instruction: str = Field(min_length=1, max_length=1000)


class SectionRegenerateOut(BaseModel):
    section_key: str
    text: str


class VersionListItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    version_number: int
    edited_by: uuid.UUID | None = None
    changed_sections: list[str] = []
    created_at: datetime


class VersionDetailOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    version_number: int
    content_json: dict | None = None
    edited_by: uuid.UUID | None = None
    created_at: datetime


class ApproveRequest(BaseModel):
    remarks: str | None = Field(default=None, max_length=2000)

    @field_validator("remarks", mode="before")
    @classmethod
    def _strip_optional(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value


class RejectRequest(BaseModel):
    remarks: str = Field(min_length=1, max_length=2000)

    @field_validator("remarks", mode="before")
    @classmethod
    def _strip_required(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("remarks")
    @classmethod
    def _require_remarks(cls, value: str) -> str:
        if not value:
            raise ValueError("remarks must not be empty")
        return value


class ApprovalOut(BaseModel):
    id: uuid.UUID
    document_id: uuid.UUID
    reviewer_id: uuid.UUID
    reviewer_name: str | None = None
    action: str
    remarks: str | None = None
    created_at: datetime


class ReviewQueueItemOut(DocumentListItemOut):
    owner_id: uuid.UUID | None = None
    owner_name: str | None = None
    owner_email: str | None = None
    submitted_at: datetime | None = None
