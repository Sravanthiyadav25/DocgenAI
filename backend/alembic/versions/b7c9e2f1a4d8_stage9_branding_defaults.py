"""stage 9 branding defaults

Revision ID: b7c9e2f1a4d8
Revises: 9a3844c301c5
Create Date: 2026-11-10 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op


revision: str = 'b7c9e2f1a4d8'
down_revision: Union[str, None] = '9a3844c301c5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Branding was not configurable before Stage 9, so the old model default
    # (#2563eb) was never a deliberate user choice. Clear it for users who have
    # no actual branding configured, so default document styling stays intact.
    op.execute(
        """
        UPDATE users
        SET brand_color = NULL
        WHERE brand_color = '#2563eb'
          AND org_name IS NULL
          AND letterhead_logo_url IS NULL
        """
    )


def downgrade() -> None:
    # Data cleanup is intentionally irreversible: the previous value was an
    # implicit default, not user-provided branding.
    pass
