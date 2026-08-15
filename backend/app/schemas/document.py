import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class DocumentGenerateRequest(BaseModel):
    document_type_id: uuid.UUID
    title: str = Field(min_length=1, max_length=300)
    field_values: dict[str, str] = Field(default_factory=dict)


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_type_id: uuid.UUID
    title: str
    status: str
    content_json: dict | None = None
    docx_path: str | None = None
    created_at: datetime
    updated_at: datetime
