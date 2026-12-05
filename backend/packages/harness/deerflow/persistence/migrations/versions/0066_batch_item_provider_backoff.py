"""Defer provider-outage item retries without consuming an attempt."""

import sqlalchemy as sa

from deerflow.persistence.migrations._helpers import safe_add_column, safe_drop_column

revision = "0066_batch_item_provider_backoff"
down_revision = "0065_batch_item_retry_generation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    safe_add_column("subagent_batch_items", sa.Column("provider_retry_count", sa.Integer(), nullable=True))
    safe_add_column("subagent_batch_items", sa.Column("not_before", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    safe_drop_column("subagent_batch_items", "not_before")
    safe_drop_column("subagent_batch_items", "provider_retry_count")
