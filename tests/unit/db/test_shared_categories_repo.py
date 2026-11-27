"""Shared category queries must work with PostgreSQL parameter typing."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from octop.infra.db.pool import SqlitePool
from octop.infra.db.repos.shared_categories import SharedCategoryRepo


class _TypedParameterConnection:
    def __init__(self, conn: Any) -> None:
        self._conn = conn

    def execute(self, sql: str, params: Any = ()) -> Any:
        if "? IS NULL" in sql:
            raise ValueError("PostgreSQL cannot infer the type of this parameter")
        return self._conn.execute(sql, params)


class _TypedParameterPool(SqlitePool):
    @contextmanager
    def connect(self) -> Iterator[_TypedParameterConnection]:
        with super().connect() as conn:
            yield _TypedParameterConnection(conn)

    @contextmanager
    def transaction(self) -> Iterator[_TypedParameterConnection]:
        with super().transaction() as conn:
            yield _TypedParameterConnection(conn)


def test_root_and_child_category_writes_avoid_untyped_null_parameters(tmp_path: Path) -> None:
    db = _TypedParameterPool(tmp_path / "categories.db")
    try:
        with db.connect() as conn:
            conn.execute(
                "CREATE TABLE shared_skill_categories ("
                "id INTEGER PRIMARY KEY AUTOINCREMENT, category_id TEXT UNIQUE, "
                "category_key TEXT, parent_id TEXT, name TEXT, sort_order INTEGER)"
            )
        repo = SharedCategoryRepo(db, "skills")
        first = repo.create("First")
        second = repo.create("Second")
        assert first is not None and second is not None
        child = repo.create("Writing", first["category_id"])
        other_child = repo.create("Audio", first["category_id"])
        assert child is not None and other_child is not None

        assert repo.rename(first["category_id"], "Media")
        assert repo.rename(child["category_id"], "Editing")
        assert repo.move(second["category_id"], "up")
        assert repo.move(other_child["category_id"], "up")

        rows = repo.list_all()
        assert [row["category_id"] for row in rows if row["parent_id"] is None] == [
            second["category_id"],
            first["category_id"],
        ]
        assert [row["category_id"] for row in rows if row["parent_id"] == first["category_id"]] == [
            other_child["category_id"],
            child["category_id"],
        ]
        assert repo.reorder(
            first["category_id"], [child["category_id"], other_child["category_id"]]
        )
        assert not repo.reorder(first["category_id"], [child["category_id"], second["category_id"]])
        assert [
            row["category_id"]
            for row in repo.list_all()
            if row["parent_id"] == first["category_id"]
        ] == [child["category_id"], other_child["category_id"]]
    finally:
        db.close()
