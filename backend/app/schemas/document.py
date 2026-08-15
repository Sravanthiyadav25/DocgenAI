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
    document_type_id: uuid.UUID
    title: str
    status: str
    content_json: dict | None = None
    docx_path: str | None = None
    created_at: datetime
    updated_at: datetime
