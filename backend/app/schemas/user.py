import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    email: EmailStr
    role: str
    org_name: str | None = None
    letterhead_logo_url: str | None = None
    brand_color: str | None = None
    created_at: datetime


class BrandingFields(BaseModel):
    org_name: str | None = Field(default=None, max_length=200)
    brand_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")

    @field_validator("org_name", "brand_color", mode="before")
    @classmethod
    def _blank_to_none(cls, value: object) -> object:
        if isinstance(value, str):
            stripped = value.strip()
            return stripped or None
        return value

    @field_validator("brand_color")
    @classmethod
    def _normalize_color(cls, value: str | None) -> str | None:
        return value.lower() if value else value


class UserUpdate(BrandingFields):
    name: str | None = Field(default=None, max_length=200)


class BrandingUpdate(BrandingFields):
    pass
