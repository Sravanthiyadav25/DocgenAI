"""unique document type name

Revision ID: 9a3844c301c5
Revises: 3928cf1e7862
Create Date: 2026-08-06 19:21:33.337227

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '9a3844c301c5'
down_revision: Union[str, None] = '3928cf1e7862'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index(
        op.f("uq_document_types_name"), "document_types", ["name"], unique=True
    )


def downgrade() -> None:
    op.drop_index(op.f("uq_document_types_name"), table_name="document_types")
