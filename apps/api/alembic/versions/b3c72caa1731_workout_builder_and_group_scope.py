"""Separate group sharing and record the workout activity."""

import sqlalchemy as sa
from alembic import op

revision = "b3c72caa1731"
down_revision = "fc83a61d902e"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "households",
        sa.Column("sharing_scope", sa.String(16), server_default="both", nullable=False),
    )
    op.add_column("workout_templates", sa.Column("activity_type", sa.String(32)))


def downgrade() -> None:
    if (
        op.get_bind()
        .execute(sa.text("SELECT 1 FROM households WHERE sharing_scope <> 'both' LIMIT 1"))
        .first()
    ):
        raise RuntimeError("Scoped groups exist; downgrading would broaden group access.")
    op.drop_column("workout_templates", "activity_type")
    op.drop_column("households", "sharing_scope")
