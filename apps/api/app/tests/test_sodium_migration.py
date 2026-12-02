import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import Column, Float, MetaData, String, Table, create_engine, inspect, select


def test_additive_sodium_upgrade_keeps_old_values_unknown_and_is_reversible() -> None:
    file = Path(__file__).parents[2] / "alembic/versions/fc83a61d902e_sodium_nutrition.py"
    spec = importlib.util.spec_from_file_location("sodium_migration", file)
    assert spec and spec.loader
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    assert migration.down_revision == "c419fa3a8210"
    engine = create_engine("sqlite:///:memory:")
    fields = {
        "macro_profile_targets": "daily_sodium_mg",
        "recipe_macro_profiles": "sodium_mg_per_serving",
        "meal_macro_confirmations": "sodium_mg",
    }
    with engine.begin() as connection:
        schema = MetaData()
        tables = {
            name: Table(name, schema, Column("id", String(36)), Column("calories", Float))
            for name in fields
        }
        schema.create_all(connection)
        for table in tables.values():
            connection.execute(table.insert().values(id="legacy", calories=300))
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
        for name, field in fields.items():
            table = Table(name, MetaData(), autoload_with=connection)
            assert connection.execute(select(table.c.calories, table.c[field])).one() == (
                300,
                None,
            )
            for value in [0, 450.5, None]:
                connection.execute(table.update().values({field: value}))
                assert connection.execute(select(table.c[field])).scalar() == value
        with Operations.context(MigrationContext.configure(connection)):
            migration.downgrade()
        for name in fields:
            table = Table(name, MetaData(), autoload_with=connection)
            assert connection.execute(select(table.c.calories)).scalar() == 300
            assert [column["name"] for column in inspect(connection).get_columns(name)] == [
                "id",
                "calories",
            ]
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
        for name, field in fields.items():
            table = Table(name, MetaData(), autoload_with=connection)
            assert connection.execute(select(table.c[field])).scalar() is None
    engine.dispose()
