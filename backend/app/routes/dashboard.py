from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db_session
from app.core.deps import get_current_admin
from app.models.user import User
from app.schemas.dashboard import (
    AnalyticsOut,
    AnalyticsTotalsOut,
    CategoryCountOut,
    MonthCountOut,
    NamedCountOut,
    StatusCountsOut,
)

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

CATEGORIES = ("academic", "institutional", "professional", "certificate", "custom")


@router.get("/analytics", response_model=AnalyticsOut)
async def get_analytics(
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_admin),
) -> AnalyticsOut:
    monthly_rows = (
        await db.execute(
            text("""
                WITH months AS (
                    SELECT generate_series(
                        date_trunc('month', now()) - INTERVAL '5 months',
                        date_trunc('month', now()),
                        INTERVAL '1 month'
                    ) AS month_start
                )
                SELECT to_char(m.month_start, 'YYYY-MM') AS month,
                       COUNT(d.id)::int AS count
                FROM months m
                LEFT JOIN documents d
                  ON d.created_at >= m.month_start
                 AND d.created_at < m.month_start + INTERVAL '1 month'
                GROUP BY m.month_start
                ORDER BY m.month_start
            """)
        )
    ).mappings().all()

    type_rows = (
        await db.execute(
            text("""
                SELECT dt.name AS name,
                       dt.category::text AS category,
                       COUNT(d.id)::int AS count
                FROM documents d
                JOIN document_types dt ON dt.id = d.document_type_id
                GROUP BY dt.id, dt.name, dt.category
                ORDER BY COUNT(d.id) DESC, dt.name ASC
                LIMIT 8
            """)
        )
    ).mappings().all()

    category_rows = (
        await db.execute(
            text("""
                SELECT dt.category::text AS category,
                       COUNT(d.id)::int AS count
                FROM documents d
                JOIN document_types dt ON dt.id = d.document_type_id
                GROUP BY dt.category
            """)
        )
    ).mappings().all()

    status_row = (
        await db.execute(
            text("""
                SELECT COUNT(*) FILTER (WHERE status = 'draft')::int AS draft,
                       COUNT(*) FILTER (WHERE status = 'submitted')::int AS submitted,
                       COUNT(*) FILTER (WHERE status = 'approved')::int AS approved
                FROM documents
            """)
        )
    ).mappings().one()

    totals_row = (
        await db.execute(
            text("""
                SELECT (SELECT COUNT(*)::int FROM users) AS users,
                       (SELECT COUNT(*)::int FROM documents) AS documents,
                       (SELECT COUNT(*)::int FROM document_versions) AS versions,
                       COALESCE(
                           (SELECT COUNT(*)::float FROM document_versions)
                           / NULLIF((SELECT COUNT(*)::float FROM documents), 0),
                           0
                       )::float8 AS average_versions_per_document
            """)
        )
    ).mappings().one()

    approval_row = (
        await db.execute(
            text("""
                WITH submissions AS (
                    SELECT document_id, MAX(created_at) AS submitted_at
                    FROM approvals
                    WHERE status = 'pending'
                    GROUP BY document_id
                ),
                approvals_after AS (
                    SELECT a.document_id, MIN(a.created_at) AS approved_at
                    FROM approvals a
                    JOIN submissions s ON s.document_id = a.document_id
                    WHERE a.status = 'approved'
                      AND a.created_at >= s.submitted_at
                    GROUP BY a.document_id
                )
                SELECT AVG(
                    EXTRACT(EPOCH FROM (aa.approved_at - s.submitted_at)) / 3600.0
                )::float8 AS average_approval_hours
                FROM submissions s
                JOIN approvals_after aa ON aa.document_id = s.document_id
            """)
        )
    ).mappings().one()

    category_counts = {row["category"]: int(row["count"]) for row in category_rows}
    average_approval_hours = approval_row["average_approval_hours"]

    return AnalyticsOut(
        documents_per_month=[
            MonthCountOut(month=row["month"], count=int(row["count"]))
            for row in monthly_rows
        ],
        documents_by_type=[
            NamedCountOut(
                name=row["name"],
                count=int(row["count"]),
                category=row["category"],
            )
            for row in type_rows
        ],
        documents_by_category=[
            CategoryCountOut(category=category, count=category_counts.get(category, 0))
            for category in CATEGORIES
        ],
        documents_by_status=StatusCountsOut(
            draft=int(status_row["draft"]),
            submitted=int(status_row["submitted"]),
            approved=int(status_row["approved"]),
        ),
        average_versions_per_document=round(
            float(totals_row["average_versions_per_document"]), 2
        ),
        average_approval_hours=(
            round(float(average_approval_hours), 2)
            if average_approval_hours is not None
            else None
        ),
        totals=AnalyticsTotalsOut(
            users=int(totals_row["users"]),
            documents=int(totals_row["documents"]),
            versions=int(totals_row["versions"]),
        ),
    )
