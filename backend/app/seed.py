"""Idempotent seed script.

Creates the default admin user (and, in later stages, the 15 system
document types). Safe to run repeatedly.
"""

import asyncio

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import async_session_factory
from app.core.security import hash_password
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


async def seed() -> None:
    async with async_session_factory() as db:
        await ensure_admin(db)
        await db.commit()
    print("Seed complete: admin user ensured.")


if __name__ == "__main__":
    asyncio.run(seed())
