"""Ordered category trees for the two shared catalogs."""

from __future__ import annotations

from typing import Any, Literal

from octop.infra.db.pool import DatabasePool
from octop.infra.utils.ulid import new_short_id

CategoryKind = Literal["skills", "experts"]


def _sibling_filter(parent_id: str | None) -> tuple[str, tuple[str, ...]]:
    if parent_id is None:
        return "parent_id IS NULL", ()
    return "parent_id = ?", (parent_id,)


class SharedCategoryRepo:
    def __init__(self, db: DatabasePool, kind: CategoryKind) -> None:
        self._db = db
        self._table = {
            "skills": "shared_skill_categories",
            "experts": "shared_expert_categories",
        }[kind]
        self._resource = {"skills": "shared_skills", "experts": "published_experts"}[kind]

    def list_all(self) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            rows = conn.execute(
                f"SELECT category_id, category_key, parent_id, name, sort_order "
                f"FROM {self._table} ORDER BY sort_order, id"
            ).fetchall()
        return [dict(row) for row in rows]

    def valid_assignment(self, primary: str, secondary: str) -> bool:
        with self._db.connect() as conn:
            root = conn.execute(
                f"SELECT category_id FROM {self._table} "
                "WHERE parent_id IS NULL AND category_key = ?",
                (primary,),
            ).fetchone()
            if root is None:
                return False
            if not secondary:
                return True
            return (
                conn.execute(
                    f"SELECT 1 FROM {self._table} WHERE parent_id = ? AND category_key = ?",
                    (root["category_id"], secondary),
                ).fetchone()
                is not None
            )

    def create(self, name: str, parent_id: str | None = None) -> dict[str, Any] | None:
        with self._db.transaction() as conn:
            if parent_id:
                parent = conn.execute(
                    f"SELECT category_id FROM {self._table} WHERE category_id = ? "
                    "AND parent_id IS NULL",
                    (parent_id,),
                ).fetchone()
                if parent is None:
                    return None
            sibling_sql, sibling_params = _sibling_filter(parent_id)
            duplicate = conn.execute(
                f"SELECT 1 FROM {self._table} WHERE name = ? AND {sibling_sql}",
                (name, *sibling_params),
            ).fetchone()
            if duplicate:
                raise ValueError("category name already exists")
            key = new_short_id()
            last = conn.execute(
                f"SELECT COALESCE(MAX(sort_order), 0) AS value FROM {self._table} "
                f"WHERE {sibling_sql}",
                sibling_params,
            ).fetchone()
            conn.execute(
                f"INSERT INTO {self._table}(category_id, category_key, parent_id, name, sort_order) "
                "VALUES (?, ?, ?, ?, ?)",
                (key, key, parent_id, name, int(last["value"]) + 10),
            )
        return {
            "category_id": key,
            "category_key": key,
            "parent_id": parent_id,
            "name": name,
            "sort_order": int(last["value"]) + 10,
        }

    def rename(self, category_id: str, name: str) -> bool:
        with self._db.transaction() as conn:
            row = conn.execute(
                f"SELECT parent_id FROM {self._table} WHERE category_id = ?", (category_id,)
            ).fetchone()
            if row is None:
                return False
            parent_id = row["parent_id"]
            sibling_sql, sibling_params = _sibling_filter(parent_id)
            duplicate = conn.execute(
                f"SELECT 1 FROM {self._table} WHERE name = ? AND category_id <> ? "
                f"AND {sibling_sql}",
                (name, category_id, *sibling_params),
            ).fetchone()
            if duplicate:
                raise ValueError("category name already exists")
            conn.execute(
                f"UPDATE {self._table} SET name = ? WHERE category_id = ?",
                (name, category_id),
            )
            return True

    def move(self, category_id: str, direction: Literal["up", "down"]) -> bool:
        with self._db.transaction() as conn:
            row = conn.execute(
                f"SELECT parent_id FROM {self._table} WHERE category_id = ?", (category_id,)
            ).fetchone()
            if row is None:
                return False
            parent_id = row["parent_id"]
            sibling_sql, sibling_params = _sibling_filter(parent_id)
            siblings = conn.execute(
                f"SELECT category_id FROM {self._table} WHERE {sibling_sql} "
                "ORDER BY sort_order, id",
                sibling_params,
            ).fetchall()
            ids = [item["category_id"] for item in siblings]
            index = ids.index(category_id)
            target = index + (-1 if direction == "up" else 1)
            if target < 0 or target >= len(ids):
                return True
            ids[index], ids[target] = ids[target], ids[index]
            for position, item_id in enumerate(ids, start=1):
                conn.execute(
                    f"UPDATE {self._table} SET sort_order = ? WHERE category_id = ?",
                    (position * 10, item_id),
                )
        return True

    def reorder(self, parent_id: str | None, category_ids: list[str]) -> bool:
        """Replace the complete order of one sibling group in a single transaction."""
        with self._db.transaction() as conn:
            sibling_sql, sibling_params = _sibling_filter(parent_id)
            rows = conn.execute(
                f"SELECT category_id FROM {self._table} WHERE {sibling_sql}",
                sibling_params,
            ).fetchall()
            existing = {row["category_id"] for row in rows}
            if len(category_ids) != len(existing) or set(category_ids) != existing:
                return False
            for position, category_id in enumerate(category_ids, start=1):
                conn.execute(
                    f"UPDATE {self._table} SET sort_order = ? WHERE category_id = ?",
                    (position * 10, category_id),
                )
        return True

    def delete(self, category_id: str) -> str:
        with self._db.transaction() as conn:
            row = conn.execute(
                f"SELECT category_key, parent_id FROM {self._table} WHERE category_id = ?",
                (category_id,),
            ).fetchone()
            if row is None:
                return "missing"
            if conn.execute(
                f"SELECT 1 FROM {self._table} WHERE parent_id = ?", (category_id,)
            ).fetchone():
                return "in_use"
            if row["parent_id"] is None:
                used = conn.execute(
                    f"SELECT 1 FROM {self._resource} WHERE primary_category = ? LIMIT 1",
                    (row["category_key"],),
                ).fetchone()
            else:
                parent = conn.execute(
                    f"SELECT category_key FROM {self._table} WHERE category_id = ?",
                    (row["parent_id"],),
                ).fetchone()
                used = conn.execute(
                    f"SELECT 1 FROM {self._resource} "
                    "WHERE primary_category = ? AND category = ? LIMIT 1",
                    (parent["category_key"], row["category_key"]),
                ).fetchone()
            if used:
                return "in_use"
            conn.execute(f"DELETE FROM {self._table} WHERE category_id = ?", (category_id,))
        return "deleted"
