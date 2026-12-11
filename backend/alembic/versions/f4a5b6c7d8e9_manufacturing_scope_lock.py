"""Keep the material/rules approval scope immutable at the database boundary.

Revision ID: f4a5b6c7d8e9
Revises: e3f4a5b6c7d8
"""
from alembic import op

revision = "f4a5b6c7d8e9"
down_revision = "e3f4a5b6c7d8"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE FUNCTION enforce_manufacturing_scope_immutability()
        RETURNS trigger AS $$
        BEGIN
            IF (OLD.edit_metadata -> 'manufacturing_context') IS DISTINCT FROM
               (NEW.edit_metadata -> 'manufacturing_context')
               OR OLD.manufacturing_rules_version IS DISTINCT FROM NEW.manufacturing_rules_version THEN
                RAISE EXCEPTION 'manufacturing scope is immutable; create a new design version';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        CREATE TRIGGER trg_manufacturing_scope_immutability
        BEFORE UPDATE ON design_versions
        FOR EACH ROW EXECUTE FUNCTION enforce_manufacturing_scope_immutability();
    """)


def downgrade():
    op.execute("DROP TRIGGER trg_manufacturing_scope_immutability ON design_versions")
    op.execute("DROP FUNCTION enforce_manufacturing_scope_immutability()")
