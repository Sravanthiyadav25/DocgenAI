from pydantic import BaseModel


class MonthCountOut(BaseModel):
    month: str
    count: int


class NamedCountOut(BaseModel):
    name: str
    count: int
    category: str | None = None


class CategoryCountOut(BaseModel):
    category: str
    count: int


class StatusCountsOut(BaseModel):
    draft: int
    submitted: int
    approved: int


class AnalyticsTotalsOut(BaseModel):
    users: int
    documents: int
    versions: int


class AnalyticsOut(BaseModel):
    documents_per_month: list[MonthCountOut]
    documents_by_type: list[NamedCountOut]
    documents_by_category: list[CategoryCountOut]
    documents_by_status: StatusCountsOut
    average_versions_per_document: float
    average_approval_hours: float | None = None
    totals: AnalyticsTotalsOut
