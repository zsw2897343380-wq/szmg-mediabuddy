"""SQL storage for independent shared skills and their complete file trees."""

from __future__ import annotations

import time
from typing import Any

from octop.infra.db.pool import DatabasePool
from octop.infra.utils.ulid import new_short_id


class SharedSkillRepo:
    def __init__(self, db: DatabasePool) -> None:
        self._db = db

    def list_all(self) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            return [
                dict(row)
                for row in conn.execute("SELECT * FROM shared_skills ORDER BY slug").fetchall()
            ]

    def get(self, slug: str) -> dict[str, Any] | None:
        with self._db.connect() as conn:
            row = conn.execute("SELECT * FROM shared_skills WHERE slug = ?", (slug,)).fetchone()
        return dict(row) if row else None

    def publish(
        self,
        slug: str,
        created_by: str,
        files: list[tuple[str, bytes]],
        *,
        overwrite: bool = False,
        category: str = "",
    ) -> bool:
        """Insert atomically; conflict leaves existing contents untouched."""
        manifest = next(data.decode("utf-8") for path, data in files if path == "SKILL.md")
        now = int(time.time())
        with self._db.transaction() as conn:
            inserted = conn.execute(
                """INSERT INTO shared_skills
                (skill_id, slug, created_by, manifest, created_at, updated_at, category)
                VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (slug) DO NOTHING""",
                (new_short_id(), slug, created_by, manifest, now, now, category),
            ).rowcount
            if not inserted and not overwrite:
                return False
            row = conn.execute(
                "SELECT skill_id FROM shared_skills WHERE slug = ?", (slug,)
            ).fetchone()
            assert row is not None
            skill_id = row["skill_id"]
            conn.execute(
                "UPDATE shared_skills SET manifest = ?, updated_at = ?, category = ? WHERE skill_id = ?",
                (manifest, now, category, skill_id),
            )
            conn.execute("DELETE FROM shared_skill_files WHERE skill_id = ?", (skill_id,))
            for path, data in files:
                conn.execute(
                    "INSERT INTO shared_skill_files (skill_id, path, content) VALUES (?, ?, ?)",
                    (skill_id, path, data),
                )
        return True

    def files(self, slug: str) -> list[tuple[str, bytes]]:
        with self._db.connect() as conn:
            rows = conn.execute(
                """SELECT f.path, f.content FROM shared_skill_files f JOIN shared_skills s
                ON s.skill_id = f.skill_id WHERE s.slug = ? ORDER BY f.path""",
                (slug,),
            ).fetchall()
        return [(str(row["path"]), bytes(row["content"])) for row in rows]
