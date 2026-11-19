import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class ScanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    document_type_id: uuid.UUID | None = None
    document_id: uuid.UUID | None = None
    filename: str
    score: float
    breakdown: dict
    feedback: dict
    created_at: datetime
