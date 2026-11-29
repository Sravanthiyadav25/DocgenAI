import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.document_type import DocumentCategory


class TableHint(BaseModel):
    caption: str = Field(default="", max_length=200)
    columns: list[str] = Field(min_length=1, max_length=8)


class SectionSchemaItem(BaseModel):
    key: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=200)
    description_for_ai: str = Field(default="", max_length=1000)
    required: bool = True
    table: TableHint | None = None


class DocumentTypeCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    category: DocumentCategory
    sections: list[SectionSchemaItem] = Field(min_length=1)


class DocumentTypeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    description: str | None = None
    category: str
    sections: list[SectionSchemaItem]
    is_system_default: bool
    created_by: uuid.UUID | None = None
    created_at: datetime


def sections_from_schema(schema: dict | list) -> list[SectionSchemaItem]:
    if isinstance(schema, list):
        return [SectionSchemaItem(**s) for s in schema]
    if isinstance(schema, dict):
        # tolerate an object map: {key: {title, description_for_ai, required}}
        items = []
        for key, meta in schema.items():
            if isinstance(meta, dict):
                items.append(
                    SectionSchemaItem(key=key, title=meta.get("title", key), **{k: v for k, v in meta.items() if k != "title"})
                )
            else:
                items.append(SectionSchemaItem(key=key, title=str(meta)))
        return items
    return []
