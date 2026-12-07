"""SQL-only managed upload metadata and immutable storage profiles."""

from __future__ import annotations

from dataclasses import dataclass

from octop.infra.db.pool import DatabasePool
from octop.infra.db.repos._base import DbRow, now_ts


@dataclass(frozen=True)
class FileRecord:
    id: str
    owner_user_id: int
    config_id: str
    object_key: str
    name: str
    mime_type: str
    size_bytes: int
    sha256: str
    source: str
    created_at: int

    @classmethod
    def from_row(cls, row: DbRow) -> FileRecord:
        return cls(
            id=str(row["stored_file_id"]),
            owner_user_id=int(row["owner_user_id"]),
            config_id=str(row["config_id"]),
            object_key=str(row["object_key"]),
            name=str(row["name"]),
            mime_type=str(row["mime_type"]),
            size_bytes=int(row["size_bytes"]),
            sha256=str(row["sha256"]),
            source=str(row["source"]),
            created_at=int(row["created_at"]),
        )


class FileStorageRepo:
    def __init__(self, db: DatabasePool) -> None:
        self._db = db

    def add_config(self, config_id: str, sealed: str) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "INSERT INTO file_storage_configs(config_id, settings, created_at) "
                "VALUES (?, ?, ?) ON CONFLICT(config_id) DO NOTHING",
                (config_id, sealed, now_ts()),
            )

    def configs(self) -> list[tuple[str, str]]:
        with self._db.connect() as conn:
            return [
                (str(r["config_id"]), str(r["settings"]))
                for r in conn.execute(
                    "SELECT config_id, settings FROM file_storage_configs ORDER BY created_at, config_id"
                ).fetchall()
            ]

    def update_config(self, config_id: str, settings: str) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "UPDATE file_storage_configs SET settings = ? WHERE config_id = ?",
                (settings, config_id),
            )

    def config(self, config_id: str) -> str | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT settings FROM file_storage_configs WHERE config_id = ?", (config_id,)
            ).fetchone()
        return str(row["settings"]) if row else None

    def activate_config(self, config_id: str, setting_key: str) -> bool:
        with self._db.transaction() as conn:
            suffix = " FOR UPDATE" if self._db.dialect == "postgresql" else ""
            row = conn.execute(
                "SELECT config_id FROM file_storage_configs WHERE config_id = ?" + suffix,
                (config_id,),
            ).fetchone()
            if row is None:
                return False
            conn.execute(
                "INSERT INTO settings(key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (setting_key, config_id),
            )
        return True

    def remove_config(self, config_id: str, setting_key: str) -> bool:
        with self._db.transaction() as conn:
            # Serialize activation/deletion and referencing inserts on PostgreSQL;
            # SQLite transactions already hold the pool's write lock.
            suffix = " FOR UPDATE" if self._db.dialect == "postgresql" else ""
            conn.execute(
                "SELECT config_id FROM file_storage_configs WHERE config_id = ?" + suffix,
                (config_id,),
            ).fetchone()
            selected = conn.execute(
                "SELECT 1 FROM settings WHERE key = ? AND value = ?", (setting_key, config_id)
            ).fetchone()
            used = conn.execute(
                "SELECT 1 FROM stored_files WHERE config_id = ? LIMIT 1", (config_id,)
            ).fetchone()
            if selected or used:
                return False
            conn.execute("DELETE FROM file_storage_configs WHERE config_id = ?", (config_id,))
        return True

    def add(self, row: FileRecord) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "INSERT INTO stored_files(stored_file_id, owner_user_id, config_id, object_key, "
                "name, mime_type, size_bytes, sha256, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    row.id,
                    row.owner_user_id,
                    row.config_id,
                    row.object_key,
                    row.name,
                    row.mime_type,
                    row.size_bytes,
                    row.sha256,
                    row.source,
                    row.created_at,
                ),
            )

    def get(self, file_id: str) -> FileRecord | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM stored_files WHERE stored_file_id = ?", (file_id,)
            ).fetchone()
        return FileRecord.from_row(row) if row else None

    def list_files(
        self, query: str, config_id: str | None, limit: int, offset: int
    ) -> tuple[list[FileRecord], int]:
        escaped = query.replace("!", "!!").replace("%", "!%").replace("_", "!_")
        clause = "name LIKE ? ESCAPE '!'"
        args: list[object] = [f"%{escaped}%"]
        if config_id:
            clause += " AND config_id = ?"
            args.append(config_id)
        with self._db.connect() as conn:
            total = int(
                conn.execute(
                    f"SELECT COUNT(*) AS n FROM stored_files WHERE {clause}", args
                ).fetchone()["n"]
            )
            rows = conn.execute(
                f"SELECT * FROM stored_files WHERE {clause} ORDER BY created_at DESC, stored_file_id DESC LIMIT ? OFFSET ?",
                [*args, limit, offset],
            ).fetchall()
        return [FileRecord.from_row(row) for row in rows], total

    def delete(self, file_id: str) -> None:
        with self._db.transaction() as conn:
            conn.execute("DELETE FROM stored_files WHERE stored_file_id = ?", (file_id,))
