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
        primary_category: str = "媒体技能",
        published: bool = True,
        source: str = "upload",
        archive_file_id: str | None = None,
        archive_root: str = "",
    ) -> bool:
        """Insert atomically; conflict leaves existing contents untouched."""
        manifest = next(data.decode("utf-8") for path, data in files if path == "SKILL.md")
        now = int(time.time())
        with self._db.transaction() as conn:
            inserted = conn.execute(
                """INSERT INTO shared_skills
                (skill_id, slug, created_by, manifest, created_at, updated_at, category,
                 primary_category, published, source)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (slug) DO NOTHING""",
                (
                    new_short_id(),
                    slug,
                    created_by,
                    manifest,
                    now,
                    now,
                    category,
                    primary_category,
                    int(published),
                    source,
                ),
            ).rowcount
            existing = conn.execute(
                "SELECT source FROM shared_skills WHERE slug = ?", (slug,)
            ).fetchone()
            if not inserted and (not overwrite or existing["source"] != source):
                return False
            row = conn.execute(
                "SELECT skill_id FROM shared_skills WHERE slug = ?", (slug,)
            ).fetchone()
            assert row is not None
            skill_id = row["skill_id"]
            conn.execute(
                "UPDATE shared_skills SET manifest = ?, updated_at = ?, category = ?,"
                " primary_category = ?, published = ?, archive_file_id = ?, archive_root = ? WHERE skill_id = ?",
                (
                    manifest,
                    now,
                    category,
                    primary_category,
                    int(published),
                    archive_file_id,
                    archive_root,
                    skill_id,
                ),
            )
            conn.execute("DELETE FROM shared_skill_files WHERE skill_id = ?", (skill_id,))
            for path, data in [] if archive_file_id else files:
                conn.execute(
                    "INSERT INTO shared_skill_files (skill_id, path, content) VALUES (?, ?, ?)",
                    (skill_id, path, data),
                )
        return True

    def update_listing(
        self,
        slug: str,
        *,
        primary_category: str,
        category: str,
        published: bool,
        raw: str | None = None,
        files: list[tuple[str, bytes]] | None = None,
        archive_file_id: str | None = None,
        archive_root: str = "",
    ) -> bool:
        with self._db.transaction() as conn:
            if archive_file_id is not None:
                conn.execute(
                    "UPDATE shared_skills SET archive_file_id = ?, archive_root = ? WHERE slug = ?",
                    (archive_file_id, archive_root, slug),
                )
                conn.execute(
                    "DELETE FROM shared_skill_files WHERE skill_id = (SELECT skill_id FROM shared_skills WHERE slug = ?)",
                    (slug,),
                )
            if raw is not None:
                conn.execute("UPDATE shared_skills SET manifest = ? WHERE slug = ?", (raw, slug))
                conn.execute(
                    "UPDATE shared_skill_files SET content = ? WHERE path = 'SKILL.md' "
                    "AND skill_id = (SELECT skill_id FROM shared_skills WHERE slug = ?)",
                    (raw.encode("utf-8"), slug),
                )
            if files is not None:
                row = conn.execute(
                    "SELECT skill_id FROM shared_skills WHERE slug = ?", (slug,)
                ).fetchone()
                if row is None:
                    return False
                conn.execute(
                    "DELETE FROM shared_skill_files WHERE skill_id = ?", (row["skill_id"],)
                )
                for path, content in files:
                    conn.execute(
                        "INSERT INTO shared_skill_files (skill_id, path, content) VALUES (?, ?, ?)",
                        (row["skill_id"], path, content),
                    )
            return bool(
                conn.execute(
                    "UPDATE shared_skills SET primary_category = ?, category = ?, published = ?,"
                    " updated_at = ? WHERE slug = ?",
                    (primary_category, category, int(published), int(time.time()), slug),
                ).rowcount
            )

    def files(self, slug: str, *, published_only: bool = False) -> list[tuple[str, bytes]]:
        with self._db.connect() as conn:
            rows = conn.execute(
                """SELECT f.path, f.content FROM shared_skill_files f JOIN shared_skills s
                ON s.skill_id = f.skill_id WHERE s.slug = ? AND (? = 0 OR s.published = 1)
                ORDER BY f.path""",
                (slug, int(published_only)),
            ).fetchall()
        return [(str(row["path"]), bytes(row["content"])) for row in rows]

    def archive_in_use(self, file_id: str) -> bool:
        with self._db.connect() as conn:
            return (
                conn.execute(
                    "SELECT 1 FROM shared_skills WHERE archive_file_id = ? LIMIT 1", (file_id,)
                ).fetchone()
                is not None
            )
