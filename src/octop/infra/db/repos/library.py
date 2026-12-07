"""SQL metadata for personal library files and folders."""

from __future__ import annotations

from dataclasses import dataclass

from octop.infra.db.pool import DatabasePool
from octop.infra.db.repos._base import DbRow, map_rows, now_ts


@dataclass(frozen=True)
class LibraryItemRow:
    id: str
    owner_user_id: int
    parent_id: str | None
    name: str
    kind: str
    mime_type: str
    size_bytes: int
    favorite: bool
    created_at: int
    updated_at: int

    @classmethod
    def from_row(cls, row: DbRow) -> LibraryItemRow:
        return cls(
            id=str(row["library_item_id"]),
            owner_user_id=int(row["owner_user_id"]),
            parent_id=str(row["parent_id"]) if row["parent_id"] is not None else None,
            name=str(row["name"]),
            kind=str(row["kind"]),
            mime_type=str(row["mime_type"]),
            size_bytes=int(row["size_bytes"]),
            favorite=bool(row["favorite"]),
            created_at=int(row["created_at"]),
            updated_at=int(row["updated_at"]),
        )


class LibraryRepo:
    def __init__(self, db: DatabasePool) -> None:
        self._db = db

    def get(self, owner_user_id: int, item_id: str) -> LibraryItemRow | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM library_items WHERE owner_user_id = ? AND library_item_id = ?",
                (owner_user_id, item_id),
            ).fetchone()
        return LibraryItemRow.from_row(row) if row is not None else None

    def list_items(
        self,
        owner_user_id: int,
        *,
        parent_id: str | None,
        query: str,
        favorite: bool | None,
        limit: int,
        offset: int,
    ) -> tuple[list[LibraryItemRow], int]:
        clauses = ["owner_user_id = ?"]
        params: list[object] = [owner_user_id]
        if query:
            escaped = query.casefold().replace("!", "!!").replace("%", "!%").replace("_", "!_")
            clauses.append("name_key LIKE ? ESCAPE '!'")
            params.append(f"%{escaped}%")
        if favorite is not None:
            clauses.append("favorite = ?")
            params.append(int(favorite))
        if not query and favorite is None:
            if parent_id is None:
                clauses.append("parent_id IS NULL")
            else:
                clauses.append("parent_id = ?")
                params.append(parent_id)
        where = " AND ".join(clauses)
        with self._db.connect() as conn:
            total = int(
                conn.execute(
                    f"SELECT COUNT(*) AS n FROM library_items WHERE {where}", params
                ).fetchone()["n"]
            )
            rows = conn.execute(
                f"SELECT * FROM library_items WHERE {where} "
                "ORDER BY CASE WHEN kind = 'folder' THEN 0 ELSE 1 END, name_key, library_item_id "
                "LIMIT ? OFFSET ?",
                [*params, limit, offset],
            ).fetchall()
        return map_rows(rows, LibraryItemRow), total

    def create(
        self,
        *,
        item_id: str,
        owner_user_id: int,
        parent_id: str | None,
        name: str,
        kind: str,
        mime_type: str = "",
        size_bytes: int = 0,
    ) -> LibraryItemRow | None:
        ts = now_ts()
        with self._db.transaction() as conn:
            if self._db.dialect == "postgresql":
                conn.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", (owner_user_id,))
            if parent_id is not None:
                lock = " FOR UPDATE" if self._db.dialect == "postgresql" else ""
                parent = conn.execute(
                    "SELECT library_item_id FROM library_items WHERE library_item_id = ? "
                    "AND owner_user_id = ? AND kind = 'folder'" + lock,
                    (parent_id, owner_user_id),
                ).fetchone()
                if parent is None:
                    raise LookupError("library parent missing")
            row = conn.execute(
                "INSERT INTO library_items(library_item_id, owner_user_id, parent_id, name, "
                "name_key, kind, mime_type, size_bytes, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING *",
                (
                    item_id,
                    owner_user_id,
                    parent_id,
                    name,
                    name.casefold(),
                    kind,
                    mime_type,
                    size_bytes,
                    ts,
                    ts,
                ),
            ).fetchone()
        return LibraryItemRow.from_row(row) if row is not None else None

    def update(
        self,
        owner_user_id: int,
        item_id: str,
        *,
        name: str | None,
        favorite: bool | None,
        mime_type: str | None = None,
    ) -> LibraryItemRow | None:
        with self._db.transaction() as conn:
            if self._db.dialect == "postgresql":
                conn.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", (owner_user_id,))
            lock = " FOR UPDATE" if self._db.dialect == "postgresql" else ""
            current = conn.execute(
                "SELECT * FROM library_items WHERE owner_user_id = ? AND library_item_id = ?"
                + lock,
                (owner_user_id, item_id),
            ).fetchone()
            if current is None:
                return None
            if name is not None:
                conflict = conn.execute(
                    "SELECT 1 FROM library_items WHERE owner_user_id = ? AND "
                    "COALESCE(parent_id, '') = ? AND name_key = ? AND library_item_id <> ?",
                    (owner_user_id, current["parent_id"] or "", name.casefold(), item_id),
                ).fetchone()
                if conflict is not None:
                    raise FileExistsError("library name already exists")
            row = conn.execute(
                "UPDATE library_items SET name = ?, name_key = ?, favorite = ?, mime_type = ?, updated_at = ? "
                "WHERE owner_user_id = ? AND library_item_id = ? RETURNING *",
                (
                    name if name is not None else current["name"],
                    name.casefold() if name is not None else current["name_key"],
                    int(favorite) if favorite is not None else current["favorite"],
                    mime_type if mime_type is not None else current["mime_type"],
                    now_ts(),
                    owner_user_id,
                    item_id,
                ),
            ).fetchone()
        return LibraryItemRow.from_row(row) if row is not None else None

    def delete_tree(self, owner_user_id: int, item_id: str) -> list[LibraryItemRow]:
        with self._db.transaction() as conn:
            if self._db.dialect == "postgresql":
                conn.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", (owner_user_id,))
            rows = conn.execute(
                "WITH RECURSIVE subtree AS ("
                "SELECT * FROM library_items WHERE owner_user_id = ? AND library_item_id = ? "
                "UNION ALL SELECT child.* FROM library_items child JOIN subtree parent "
                "ON child.parent_id = parent.library_item_id WHERE child.owner_user_id = ?) "
                "SELECT * FROM subtree",
                (owner_user_id, item_id, owner_user_id),
            ).fetchall()
            conn.execute(
                "DELETE FROM library_items WHERE owner_user_id = ? AND library_item_id = ?",
                (owner_user_id, item_id),
            )
        return map_rows(rows, LibraryItemRow)
