"""Add optional sodium tracking without inventing values for historical meals."""

import sqlalchemy as sa

from alembic import op

revision = "fc83a61d902e"
down_revision = "c419fa3a8210"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("macro_profile_targets", sa.Column("daily_sodium_mg", sa.Float(), nullable=True))
    op.add_column("recipe_macro_profiles", sa.Column("sodium_mg_per_serving", sa.Float(), nullable=True))
    op.add_column("meal_macro_confirmations", sa.Column("sodium_mg", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("meal_macro_confirmations", "sodium_mg")
    op.drop_column("recipe_macro_profiles", "sodium_mg_per_serving")
    op.drop_column("macro_profile_targets", "daily_sodium_mg")
