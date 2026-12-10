"""Create durable benchmark tables."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0001_benchmarks"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "simulation_runs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("owner", sa.String(40), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("mode", sa.String(12), nullable=False),
        sa.Column("config", JSONB, nullable=False),
        sa.Column("seed", sa.String(10), nullable=False),
        sa.Column("schema_version", sa.Integer, nullable=False),
        sa.Column("engine_version", sa.String(32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("error", sa.String(500)),
        sa.CheckConstraint("status in ('queued','running','completed','cancelled','failed')"),
        sa.CheckConstraint("mode in ('remote','browser')"),
    )
    op.create_index("ix_runs_recent", "simulation_runs", ["owner", "created_at", "id"])
    op.create_table(
        "run_policy_results",
        sa.Column("run_id", sa.String(36), sa.ForeignKey("simulation_runs.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("policy", sa.String(32), primary_key=True),
        sa.Column("policy_version", sa.String(32), nullable=False),
        sa.Column("model_version", sa.String(64)),
        sa.Column("payload", JSONB, nullable=False),
    )
    op.create_table(
        "run_events",
        sa.Column("run_id", sa.String(36), sa.ForeignKey("simulation_runs.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("sequence", sa.Integer, primary_key=True),
        sa.Column("time", sa.Integer, nullable=False),
        sa.Column("policy", sa.String(32), nullable=False),
        sa.Column("type", sa.String(32), nullable=False),
        sa.Column("request", sa.Integer),
        sa.Column("server", sa.String(40)),
        sa.Column("payload", JSONB, nullable=False),
    )
    op.create_table(
        "run_jobs",
        sa.Column("run_id", sa.String(36), sa.ForeignKey("simulation_runs.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("state", sa.String(12), nullable=False),
        sa.Column("attempts", sa.Integer, nullable=False),
        sa.Column("available_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("lease", sa.String(36)),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.Column("last_failure", sa.Text),
        sa.CheckConstraint("state in ('queued','running','completed','cancelled','failed')"),
    )
    op.create_index("ix_jobs_ready", "run_jobs", ["state", "available_at"])


def downgrade():
    op.drop_table("run_jobs")
    op.drop_table("run_events")
    op.drop_table("run_policy_results")
    op.drop_table("simulation_runs")
