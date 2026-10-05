import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class CommentCreate(BaseModel):
    section_key: str | None = Field(default=None, max_length=100)
    comment_text: str = Field(min_length=1, max_length=5000)

    @field_validator("section_key", "comment_text", mode="before")
    @classmethod
    def _strip_blanks(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("comment_text")
    @classmethod
    def _require_text(cls, value: str) -> str:
        if not value:
            raise ValueError("comment_text must not be empty")
        return value


class CommentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_id: uuid.UUID
    section_key: str | None = None
    user_id: uuid.UUID
    user_name: str | None = None
    comment_text: str
    created_at: datetime