"""Idempotent seed script.

Creates the default admin user and the 15 system document types.
Safe to run repeatedly.
"""

import asyncio

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import async_session_factory
from app.core.security import hash_password
from app.data.document_types import DOCUMENT_TYPES
from app.models.document_type import DocumentCategory, DocumentType
from app.models.user import Role, User


async def ensure_admin(db: AsyncSession) -> None:
    existing = await db.scalar(
        select(User).where(User.email == settings.ADMIN_EMAIL.lower())
    )
    if existing is not None:
        return
    db.add(
        User(
            name=settings.ADMIN_NAME,
            email=settings.ADMIN_EMAIL.lower(),
            password_hash=hash_password(settings.ADMIN_PASSWORD),
            role=Role.admin,
            org_name="DocuMind",
        )
    )
    await db.flush()


async def ensure_document_types(db: AsyncSession) -> None:
    existing = {
        document_type.name: document_type
        for document_type in (
            await db.scalars(
                select(DocumentType).where(
                    DocumentType.is_system_default.is_(True),
                    DocumentType.created_by.is_(None),
                )
            )
        ).all()
    }
    added = 0
    updated = 0
    for item in DOCUMENT_TYPES:
        category = DocumentCategory(item["category"])
        document_type = existing.get(item["name"])
        if document_type is None:
            db.add(
                DocumentType(
                    name=item["name"],
                    description=item["description"],
                    category=category,
                    section_schema=item["sections"],
                    is_system_default=True,
                )
            )
            added += 1
            continue
        changed = False
        if document_type.description != item["description"]:
            document_type.description = item["description"]
            changed = True
        if DocumentCategory(document_type.category) != category:
            document_type.category = category
            changed = True
        if document_type.section_schema != item["sections"]:
            document_type.section_schema = item["sections"]
            changed = True
        if changed:
            updated += 1
    if added or updated:
        await db.flush()
        print(
            f"Seeded {added} document type(s); updated {updated} existing system type(s)."
        )
    else:
        print("All document types are up to date.")


async def seed() -> None:
    async with async_session_factory() as db:
        await ensure_admin(db)
        await ensure_document_types(db)
        await db.commit()
    print("Seed complete.")


if __name__ == "__main__":
    asyncio.run(seed())
