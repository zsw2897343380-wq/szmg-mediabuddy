"""Library metadata, inherited sharing and per-user navigation state."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from octop.infra.db.pool import DatabasePool
from octop.infra.db.project_events import project_event
from octop.infra.db.repos._base import DbRow, map_rows, now_ts
from octop.infra.utils.ulid import new_ulid

# UNION deduplicates overlapping grants, including an owner who can see every node.
_ACCESS = """WITH RECURSIVE direct_access(item_id, permission) AS (
    SELECT s.library_item_id, CASE WHEN a.user_id IS NOT NULL THEN 3
        WHEN s.permission = 'editor' THEN 2 ELSE 1 END
    FROM library_shares s LEFT JOIN library_space_admins a
        ON a.library_item_id=s.library_item_id AND a.user_id=s.user_id WHERE s.user_id = ?
    UNION SELECT s.library_item_id, CASE WHEN s.permission='editor' THEN 2 ELSE 1 END
    FROM library_group_shares s JOIN user_group g ON g.user_group_id=s.user_group_id AND g.enabled=1
    JOIN user_group_member m ON m.user_group_id=g.user_group_id WHERE m.user_id=?
), seeds(item_id, permission) AS (
    SELECT library_item_id, 2 FROM library_items WHERE owner_user_id = ?
    UNION SELECT item_id, permission FROM direct_access
), grants(item_id, permission) AS (
    SELECT item_id, permission FROM seeds
    UNION SELECT child.library_item_id, grants.permission FROM library_items child
    JOIN grants ON child.parent_id = grants.item_id
), rights AS (SELECT item_id, MAX(permission) AS permission FROM grants GROUP BY item_id),
space_items(item_id) AS (
    SELECT library_item_id FROM library_spaces
    UNION SELECT child.library_item_id FROM library_items child
    JOIN space_items ON child.parent_id = space_items.item_id
), visible AS (
    SELECT i.library_item_id, i.owner_user_id, i.parent_id, i.name, i.name_key, i.kind,
        i.mime_type, i.size_bytes, i.created_at, i.updated_at, i.deleted_at,
        COALESCE(s.favorite, 0) AS favorite, s.accessed_at,
        COALESCE(NULLIF(u.display_name, ''), u.username) AS owner_name,
        CASE WHEN pr.item_id IS NOT NULL THEN p.name ELSE '' END AS parent_name,
        CASE WHEN sp.library_item_id IS NOT NULL THEN 1 ELSE 0 END AS is_space,
        CASE WHEN r.permission >= 2 THEN 1 ELSE 0 END AS can_edit,
        CASE WHEN r.permission = 3 OR i.owner_user_id = ? THEN 1 ELSE 0 END AS can_share,
        CASE WHEN i.owner_user_id = ? THEN 1 ELSE 0 END AS can_manage,
        CASE WHEN i.owner_user_id = ? OR (r.permission = 3 AND sp.library_item_id IS NULL) OR (r.permission = 2 AND NOT EXISTS (
            SELECT 1 FROM direct_access direct WHERE direct.item_id = i.library_item_id)) THEN 1 ELSE 0 END AS can_delete
    FROM library_items i JOIN rights r ON r.item_id = i.library_item_id
    JOIN users u ON u.id = i.owner_user_id
    LEFT JOIN library_items p ON p.library_item_id = COALESCE(i.parent_id, i.trash_parent_id)
    LEFT JOIN rights pr ON pr.item_id = p.library_item_id
    LEFT JOIN library_spaces sp ON sp.library_item_id = i.library_item_id
    LEFT JOIN library_user_state s ON s.library_item_id = i.library_item_id AND s.user_id = ?
) """

_DOCUMENT_PATTERNS = [
    "%." + extension
    for extension in (
        "doc",
        "docx",
        "xls",
        "xlsx",
        "ppt",
        "pptx",
        "odt",
        "ods",
        "odp",
        "md",
        "csv",
        "json",
    )
]
_DOCUMENT = (
    "(mime_type LIKE ? OR mime_type = ? OR "
    + " OR ".join("name_key LIKE ?" for _ in _DOCUMENT_PATTERNS)
    + ")"
)
_DOCUMENT_PARAMS = ["text/%", "application/pdf", *_DOCUMENT_PATTERNS]
_TYPES: dict[str, tuple[str, list[str]]] = {
    "folder": ("kind = 'folder'", []),
    "document": (f"kind = 'file' AND {_DOCUMENT}", _DOCUMENT_PARAMS),
    "image": ("kind = 'file' AND mime_type LIKE ?", ["image/%"]),
    "audio": ("kind = 'file' AND mime_type LIKE ?", ["audio/%"]),
    "video": ("kind = 'file' AND mime_type LIKE ?", ["video/%"]),
    "other": (
        f"kind = 'file' AND NOT {_DOCUMENT} AND mime_type NOT LIKE ? "
        "AND mime_type NOT LIKE ? AND mime_type NOT LIKE ?",
        [*_DOCUMENT_PARAMS, "image/%", "audio/%", "video/%"],
    ),
}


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
    deleted_at: int | None = None
    owner_name: str = ""
    parent_name: str = ""
    accessed_at: int | None = None
    is_space: bool = False
    can_edit: bool = True
    can_manage: bool = True
    can_share: bool = False
    can_delete: bool = True
    project_owned: bool = False

    @classmethod
    def from_row(cls, row: DbRow) -> LibraryItemRow:
        data = dict(row)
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
            deleted_at=data.get("deleted_at"),
            owner_name=str(data.get("owner_name", "")),
            parent_name=str(data.get("parent_name", "")),
            accessed_at=data.get("accessed_at"),
            is_space=bool(data.get("is_space", False)),
            can_edit=bool(data.get("can_edit", True)),
            can_share=bool(data.get("can_share", False)),
            can_manage=bool(data.get("can_manage", True)),
            can_delete=bool(data.get("can_delete", True)),
        )


@dataclass(frozen=True)
class DraftOrigin:
    thread_id: str | None
    message_id: str | None
    sources_json: str
    bind_project: str | None = None


class LibraryRepo:
    def __init__(self, db: DatabasePool) -> None:
        self._db = db

    def _get(self, conn: Any, user_id: int, item_id: str) -> LibraryItemRow | None:
        row = conn.execute(
            _ACCESS + "SELECT * FROM visible WHERE deleted_at IS NULL AND library_item_id = ?",
            [user_id] * 7 + [item_id],
        ).fetchone()
        return LibraryItemRow.from_row(row) if row is not None else None

    def get(self, user_id: int, item_id: str) -> LibraryItemRow | None:
        with self._db.connect() as conn:
            return self._get(conn, user_id, item_id)

    def _lock(self, conn: Any, owner_id: int) -> None:
        if self._db.dialect == "postgresql":
            conn.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", (owner_id,))

    def _locked(self, conn: Any, user_id: int, item_id: str) -> LibraryItemRow:
        row = conn.execute(
            "SELECT owner_user_id FROM library_items WHERE library_item_id = ?", (item_id,)
        ).fetchone()
        if row is None:
            raise LookupError("library item missing")
        self._lock(conn, int(row["owner_user_id"]))
        current = self._get(conn, user_id, item_id)
        if current is None:
            raise LookupError("library item missing")
        return current

    def list_items(
        self,
        user_id: int,
        *,
        parent_id: str | None,
        query: str,
        favorite: bool | None,
        limit: int,
        offset: int,
        view: str = "mine",
        file_type: str = "all",
        sort: str = "name",
    ) -> tuple[list[LibraryItemRow], int]:
        clauses: list[str] = [] if view == "trash" else ["deleted_at IS NULL"]
        params: list[object] = [user_id] * 7
        if view == "trash":
            clauses.extend(["deleted_at IS NOT NULL", "parent_id IS NULL", "owner_user_id = ?"])
            params.append(user_id)
        elif favorite is not None:
            clauses.append("favorite = ?")
            params.append(int(favorite))
        elif parent_id:
            clauses.append("parent_id = ?")
            params.append(parent_id)
        elif view == "documents":
            clauses.append("kind = 'file'")
        elif view == "recent":
            clauses.append("accessed_at IS NOT NULL")
        elif view == "favorites":
            clauses.append("favorite = 1")
        elif view == "shared":
            clauses.append("owner_user_id <> ?")
            params.append(user_id)
            if not query:
                clauses.append("library_item_id IN (SELECT item_id FROM direct_access)")
        elif view == "spaces":
            clauses.append(
                "library_item_id IN (SELECT item_id FROM space_items)" if query else "is_space = 1"
            )
        else:
            clauses.extend(
                ["owner_user_id = ?", "library_item_id NOT IN (SELECT item_id FROM space_items)"]
            )
            params.append(user_id)
            if not query:
                clauses.append("parent_id IS NULL")
        if query:
            escaped = query.casefold().replace("!", "!!").replace("%", "!%").replace("_", "!_")
            clauses.append("name_key LIKE ? ESCAPE '!'")
            params.append(f"%{escaped}%")
        if file_type in _TYPES:
            clause, values = _TYPES[file_type]
            clauses.append(clause)
            params.extend(values)
        where = " AND ".join(clauses) or "1 = 1"
        order = {
            "name": "CASE WHEN kind = 'folder' THEN 0 ELSE 1 END, name_key",
            "updated": "updated_at DESC",
            "accessed": "COALESCE(accessed_at, 0) DESC",
        }[sort]
        if view == "trash":
            order = "deleted_at DESC"
        with self._db.connect() as conn:
            total = int(
                conn.execute(
                    _ACCESS + f"SELECT COUNT(*) AS n FROM visible WHERE {where}", params
                ).fetchone()["n"]
            )
            rows = conn.execute(
                _ACCESS
                + f"SELECT * FROM visible WHERE {where} ORDER BY {order}, library_item_id LIMIT ? OFFSET ?",
                [*params, limit, offset],
            ).fetchall()
        return map_rows(rows, LibraryItemRow), total

    def folder_has_other_readers(self, item_id: str, project_id: str | None) -> bool:
        """Fail closed when a destination inherits additional grants."""
        with self._db.connect() as conn:
            row = conn.execute(
                """WITH RECURSIVE path(item_id,parent_id) AS (
                SELECT library_item_id,parent_id FROM library_items WHERE library_item_id=?
                UNION SELECT i.library_item_id,i.parent_id FROM library_items i JOIN path p
                ON p.parent_id=i.library_item_id)
                SELECT 1 FROM path WHERE item_id IN (SELECT library_item_id FROM library_shares)
                OR item_id IN (SELECT library_item_id FROM library_group_shares)
                OR item_id IN (SELECT library_item_id FROM library_spaces)
                OR item_id IN (SELECT library_item_id FROM project_library WHERE project_id<>?)
                LIMIT 1""",
                (item_id, project_id or ""),
            ).fetchone()
        return row is not None

    def cached_text(self, version: str, name: str) -> str | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT body FROM library_text_cache WHERE version_id=? AND filename=?",
                (version, name),
            ).fetchone()
        return row["body"] if row else None

    def cache_text(self, version: str, name: str, text: str) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "INSERT INTO library_text_cache(version_id,filename,body) SELECT version_id,?,? FROM library_versions WHERE version_id=? ON CONFLICT(version_id) DO UPDATE SET filename=excluded.filename,body=excluded.body",
                (name, text, version),
            )

    def descendants(self, user: int, folder: str) -> set[str]:
        with self._db.connect() as conn:
            if not self._get(conn, user, folder):
                return set()
            rows = conn.execute(
                """WITH RECURSIVE descendants(item_id) AS (
                 SELECT library_item_id FROM library_items WHERE parent_id=? AND deleted_at IS NULL
                 UNION SELECT i.library_item_id FROM library_items i JOIN descendants d ON i.parent_id=d.item_id
                 WHERE i.deleted_at IS NULL) SELECT item_id FROM descendants""",
                (folder,),
            ).fetchall()
        return {r["item_id"] for r in rows}

    def append_version(
        self,
        item_id: str,
        actor: int,
        project_id: str | None,
        base: str,
        content: bytes,
        origin: str,
        note: str,
    ) -> str:
        version = new_ulid()
        ts = now_ts()
        with self._db.transaction() as conn:
            if project_id:
                lock = " FOR UPDATE" if self._db.dialect == "postgresql" else ""
                if not conn.execute(
                    "SELECT asset_id FROM project_assets JOIN agents ON agent_id=project_id WHERE asset_id=? AND project_id=? AND archived=0"
                    + lock,
                    (item_id, project_id),
                ).fetchone():
                    raise PermissionError
            elif not self._locked(conn, actor, item_id).can_edit:
                raise PermissionError
            row = conn.execute(
                """INSERT INTO library_versions(version_id,item_id,asset_id,revision,base_version,author_id,created_at,origin,note,size_bytes,payload)
              SELECT ?,item_id,asset_id,revision+1,version_id,?,?,?,?,?,? FROM library_versions
              WHERE (item_id=? OR asset_id=?) AND version_id=? ON CONFLICT DO NOTHING RETURNING version_id""",
                (version, actor, ts, origin, note, len(content), content, item_id, item_id, base),
            ).fetchone()
            if not row:
                raise FileExistsError
            if project_id:
                conn.execute(
                    "UPDATE project_assets SET size_bytes=?,updated_at=? WHERE asset_id=?",
                    (len(content), ts, item_id),
                )
                project_event(conn, project_id, actor, "file", "version", item_id)
            else:
                conn.execute(
                    "UPDATE library_items SET size_bytes=?,updated_at=? WHERE library_item_id=?",
                    (len(content), ts, item_id),
                )
        return version

    def payload(self, item_id: str, version_id: str | None = None) -> bytes | None:
        query = "SELECT payload FROM library_versions WHERE (item_id=? OR asset_id=?)"
        params = [item_id, item_id]
        if version_id:
            query += " AND version_id=?"
            params.append(version_id)
        with self._db.connect() as conn:
            row = conn.execute(query + " ORDER BY revision DESC LIMIT 1", params).fetchone()
        if not row and version_id:
            raise LookupError(item_id)
        return bytes(row["payload"]) if row and row["payload"] is not None else None

    def versions(self, item_id: str) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT v.version_id,v.revision,v.base_version,v.created_at,v.origin,v.note,v.size_bytes,u.username AS author FROM library_versions v LEFT JOIN users u ON u.id=v.author_id WHERE v.item_id=? OR v.asset_id=? ORDER BY revision DESC",
                (item_id, item_id),
            ).fetchall()
        return [dict(row) for row in rows]

    def personal_items(
        self, owner: int, kind: str, size: int | None = None
    ) -> list[LibraryItemRow]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM library_items WHERE owner_user_id=? AND deleted_at IS NULL AND kind=?"
                + (" AND size_bytes=?" if size is not None else "")
                + " ORDER BY name",
                (owner, kind, size) if size is not None else (owner, kind),
            ).fetchall()
        return [LibraryItemRow.from_row(r) for r in rows]

    def annotation(self, version: str) -> dict[str, str]:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT summary,tags,topic FROM library_annotations WHERE version_id=?", (version,)
            ).fetchone()
        return dict(row) if row else {}

    def owned_child(self, owner: int, parent: str | None, name: str) -> LibraryItemRow | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM library_items WHERE owner_user_id=? AND "
                "COALESCE(parent_id,'')=? AND name_key=? AND deleted_at IS NULL",
                (owner, parent or "", name.casefold()),
            ).fetchone()
        return LibraryItemRow.from_row(row) if row else None

    def draft_origin(self, owner: int, item_id: str) -> DraftOrigin | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT d.* FROM library_drafts d JOIN library_items i "
                "ON d.library_item_id=i.library_item_id "
                "WHERE i.owner_user_id=? AND i.library_item_id=? AND i.deleted_at IS NULL",
                (owner, item_id),
            ).fetchone()
        return (
            DraftOrigin(row["thread_id"], row["message_id"], row["sources_json"]) if row else None
        )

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
        actor_id: int | None = None,
        is_space: bool = False,
        draft: DraftOrigin | None = None,
    ) -> LibraryItemRow | None:
        actor = actor_id if actor_id is not None else owner_user_id
        ts = now_ts()
        with self._db.transaction() as conn:
            self._lock(conn, owner_user_id)
            if parent_id:
                parent = self._get(conn, actor, parent_id)
                if (
                    parent is None
                    or parent.kind != "folder"
                    or parent.owner_user_id != owner_user_id
                ):
                    raise LookupError("library parent missing")
                if not parent.can_edit:
                    raise PermissionError("read-only library folder")
            elif actor != owner_user_id:
                raise PermissionError("library owner required")
            row = conn.execute(
                "INSERT INTO library_items(library_item_id, owner_user_id, parent_id, name, name_key, kind, mime_type, size_bytes, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING library_item_id",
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
            if row is None:
                return None
            if kind == "file":
                conn.execute(
                    "INSERT INTO library_versions(version_id,item_id,revision,author_id,created_at,origin,size_bytes) VALUES (?,?,1,?,?,?,?)",
                    (new_ulid(), item_id, actor, ts, "draft" if draft else "upload", size_bytes),
                )
            if draft:
                conn.execute(
                    "INSERT INTO library_drafts(library_item_id,thread_id,message_id,sources_json) VALUES (?,?,?,?)",
                    (item_id, draft.thread_id, draft.message_id, draft.sources_json),
                )
                if draft.bind_project:
                    conn.execute(
                        "INSERT INTO project_library(project_id,library_item_id) VALUES (?,?)",
                        (draft.bind_project, item_id),
                    )
            if is_space:
                conn.execute("INSERT INTO library_spaces(library_item_id) VALUES (?)", (item_id,))
            return self._get(conn, actor, item_id)

    def update(
        self,
        user_id: int,
        item_id: str,
        *,
        name: str | None,
        favorite: bool | None,
        mime_type: str | None = None,
    ) -> LibraryItemRow | None:
        with self._db.transaction() as conn:
            current = self._locked(conn, user_id, item_id)
            if name is not None:
                if not current.can_edit:
                    raise PermissionError("read-only library item")
                self._check_name(conn, current.owner_user_id, current.parent_id, name, item_id)
                conn.execute(
                    "UPDATE library_items SET name = ?, name_key = ?, mime_type = ?, updated_at = ? WHERE library_item_id = ?",
                    (name, name.casefold(), mime_type or current.mime_type, now_ts(), item_id),
                )
            if favorite is not None:
                conn.execute(
                    "INSERT INTO library_user_state(library_item_id, user_id, favorite) VALUES (?, ?, ?) "
                    "ON CONFLICT (library_item_id, user_id) DO UPDATE SET favorite = excluded.favorite",
                    (item_id, user_id, int(favorite)),
                )
                if current.owner_user_id == user_id:
                    conn.execute(
                        "UPDATE library_items SET favorite = ? WHERE library_item_id = ?",
                        (int(favorite), item_id),
                    )
            return self._get(conn, user_id, item_id)

    def _check_name(
        self, conn: Any, owner: int, parent_id: str | None, name: str, item_id: str
    ) -> None:
        if conn.execute(
            "SELECT 1 FROM library_items WHERE owner_user_id = ? AND COALESCE(parent_id, '') = ? AND name_key = ? AND deleted_at IS NULL AND library_item_id <> ?",
            (owner, parent_id or "", name.casefold(), item_id),
        ).fetchone():
            raise FileExistsError("library name already exists")

    def move(
        self,
        user_id: int,
        item_id: str,
        parent_id: str | None,
        *,
        annotation: tuple[str, str, str, str] | None = None,
        expected_parent: str | None = None,
    ) -> LibraryItemRow:
        with self._db.transaction() as conn:
            current = self._locked(conn, user_id, item_id)
            if not current.can_manage:
                raise PermissionError("library owner required")
            if current.is_space:
                raise ValueError("space roots cannot be moved")
            ancestor = parent_id
            while ancestor:
                if ancestor == item_id:
                    raise ValueError("library folder cycle")
                parent = self._get(conn, user_id, ancestor)
                if parent is None or parent.kind != "folder" or parent.owner_user_id != user_id:
                    raise ValueError("invalid library destination")
                ancestor = parent.parent_id
            if annotation:
                head = conn.execute(
                    "SELECT version_id FROM library_versions WHERE item_id=? ORDER BY revision DESC LIMIT 1",
                    (item_id,),
                ).fetchone()
                if (
                    not head
                    or head["version_id"] != annotation[0]
                    or current.parent_id != expected_parent
                ):
                    raise RuntimeError("stale preview")
                conn.execute(
                    """INSERT INTO library_annotations(version_id,summary,tags,topic) VALUES(?,?,?,?)
                    ON CONFLICT(version_id) DO UPDATE SET summary=excluded.summary,tags=excluded.tags,topic=excluded.topic""",
                    annotation,
                )
            if current.parent_id != parent_id:
                conn.execute(
                    self._TREE
                    + "DELETE FROM library_invitations WHERE inviter_id<>? AND library_item_id IN (SELECT library_item_id FROM subtree)",
                    (item_id, user_id),
                )
            self._check_name(conn, user_id, parent_id, current.name, item_id)
            conn.execute(
                "UPDATE library_items SET parent_id = ?, updated_at = ? WHERE library_item_id = ?",
                (parent_id, now_ts(), item_id),
            )
            result = self._get(conn, user_id, item_id)
            assert result is not None
            return result

    _TREE = """WITH RECURSIVE subtree AS (
        SELECT * FROM library_items WHERE library_item_id = ?
        UNION ALL SELECT child.* FROM library_items child JOIN subtree parent
        ON child.parent_id = parent.library_item_id
    ) """

    def trash(self, user_id: int, item_id: str) -> None:
        with self._db.transaction() as conn:
            current = self._locked(conn, user_id, item_id)
            if not current.can_delete:
                raise PermissionError("library owner required to remove a shared root")
            conn.execute(
                self._TREE
                + "DELETE FROM library_invitations WHERE library_item_id IN (SELECT library_item_id FROM subtree)",
                (item_id,),
            )
            # Detach each deletion so purging its former parent cannot cascade into it.
            conn.execute(
                self._TREE + "UPDATE library_items SET deleted_at = ? "
                "WHERE library_item_id IN (SELECT library_item_id FROM subtree)",
                (item_id, now_ts()),
            )
            conn.execute(
                "UPDATE library_items SET trash_parent_id = parent_id, parent_id = NULL WHERE library_item_id = ?",
                (item_id,),
            )

    def _trash_root(self, conn: Any, user_id: int, item_id: str) -> DbRow:
        self._lock(conn, user_id)
        row: DbRow | None = conn.execute(
            "SELECT name, trash_parent_id FROM library_items WHERE owner_user_id = ? "
            "AND library_item_id = ? AND deleted_at IS NOT NULL AND parent_id IS NULL",
            (user_id, item_id),
        ).fetchone()
        if row is None:
            raise LookupError("trash item missing")
        return row

    def restore(self, user_id: int, item_id: str) -> LibraryItemRow:
        with self._db.transaction() as conn:
            row = self._trash_root(conn, user_id, item_id)
            parent_id = row["trash_parent_id"]
            if parent_id and not self._get(conn, user_id, parent_id):
                parent_id = None
            self._check_name(conn, user_id, parent_id, row["name"], item_id)
            conn.execute(
                "UPDATE library_items SET parent_id = ?, trash_parent_id = NULL WHERE library_item_id = ?",
                (parent_id, item_id),
            )
            conn.execute(
                self._TREE + "UPDATE library_items SET deleted_at = NULL "
                "WHERE library_item_id IN (SELECT library_item_id FROM subtree)",
                (item_id,),
            )
            result = self._get(conn, user_id, item_id)
            assert result is not None
            return result

    def purge(self, user_id: int, item_id: str) -> list[LibraryItemRow]:
        with self._db.transaction() as conn:
            self._trash_root(conn, user_id, item_id)
            rows = conn.execute(self._TREE + "SELECT * FROM subtree", (item_id,)).fetchall()
            conn.execute("DELETE FROM library_items WHERE library_item_id = ?", (item_id,))
        return map_rows(rows, LibraryItemRow)

    def visit(self, user_id: int, item_id: str) -> None:
        with self._db.transaction() as conn:
            self._locked(conn, user_id, item_id)
            conn.execute(
                "INSERT INTO library_user_state(library_item_id, user_id, accessed_at) VALUES (?, ?, ?) "
                "ON CONFLICT (library_item_id, user_id) DO UPDATE SET accessed_at = excluded.accessed_at",
                (item_id, user_id, now_ts()),
            )

    _SOURCES = """WITH RECURSIVE sources(item_id, parent_id, name) AS (
                    SELECT library_item_id, parent_id, name FROM library_items WHERE library_item_id = ?
                    UNION SELECT p.library_item_id, p.parent_id, p.name FROM library_items p
                    JOIN sources child ON child.parent_id = p.library_item_id WHERE p.owner_user_id = ?
                )
"""

    def invitation_status(self, user_id: int, item_id: str) -> dict[str, Any] | None:
        with self._db.connect() as conn:
            item = self._get(conn, user_id, item_id)
            if not item or not item.can_share:
                raise PermissionError
            row = conn.execute(
                "SELECT permission, expires_at FROM library_invitations WHERE library_item_id=?",
                (item_id,),
            ).fetchone()
            return dict(row) if row else None

    def replace_invitation(
        self, user_id: int, item_id: str, digest: str | None, permission: str, expires: int
    ) -> None:
        with self._db.transaction() as conn:
            if not self._locked(conn, user_id, item_id).can_share:
                raise PermissionError
            conn.execute("DELETE FROM library_invitations WHERE library_item_id=?", (item_id,))
            if digest:
                conn.execute(
                    "INSERT INTO library_invitations(library_item_id,token_hash,inviter_id,permission,expires_at) VALUES (?,?,?,?,?)",
                    (item_id, digest, user_id, permission, expires),
                )

    def invitation(
        self, user_id: int, item_id: str, digest: str, accept: bool
    ) -> dict[str, Any] | None:
        with self._db.transaction() as conn:
            owner = conn.execute(
                "SELECT owner_user_id FROM library_items WHERE library_item_id=? AND deleted_at IS NULL",
                (item_id,),
            ).fetchone()
            if not owner:
                return None
            if accept:
                self._lock(conn, owner["owner_user_id"])
            row = conn.execute(
                """
                SELECT i.name,i.kind,i.owner_user_id,v.inviter_id,v.permission,v.expires_at,
                    COALESCE(NULLIF(u.display_name,''),u.username) AS inviter,
                    CASE WHEN sp.library_item_id IS NULL THEN 0 ELSE 1 END AS is_space,
                    EXISTS(SELECT 1 FROM library_invitation_uses WHERE token_hash=v.token_hash AND user_id=?) AS used
                FROM library_invitations v JOIN library_items i ON i.library_item_id=v.library_item_id
                JOIN users u ON u.id=v.inviter_id AND u.disabled=0
                LEFT JOIN library_spaces sp ON sp.library_item_id=i.library_item_id
                WHERE i.library_item_id=? AND v.token_hash=? AND v.expires_at>? AND i.deleted_at IS NULL
                """,
                (user_id, item_id, digest, now_ts()),
            ).fetchone()
            if not row:
                return None
            issuer = self._get(conn, row["inviter_id"], item_id)
            if not issuer or not issuer.can_share:
                return None
            if row["used"] and not self._get(conn, user_id, item_id):
                return None
            if (
                accept
                and not row["used"]
                and user_id not in (row["owner_user_id"], row["inviter_id"])
            ):
                conn.execute(
                    "INSERT INTO library_invitation_uses(token_hash,user_id) VALUES (?,?)",
                    (digest, user_id),
                )
                conn.execute(
                    "INSERT INTO library_shares(library_item_id,user_id,permission) VALUES (?,?,?) "
                    "ON CONFLICT(library_item_id,user_id) DO UPDATE SET permission=excluded.permission "
                    "WHERE library_shares.permission='viewer' AND excluded.permission='editor'",
                    (item_id, user_id, row["permission"]),
                )
            return dict(row)

    def group_access(self, user_id: int, item_id: str) -> dict[str, Any]:
        with self._db.connect() as conn:
            current = self._get(conn, user_id, item_id)
            if not current or not current.can_share:
                raise PermissionError
            groups = conn.execute(
                "SELECT user_group_id AS group_id, name FROM user_group WHERE enabled=1 ORDER BY name"
            ).fetchall()
            grants = conn.execute(
                self._SOURCES
                + """
                SELECT g.user_group_id AS group_id,g.name,g.enabled,s.permission,
                    sources.item_id AS source_id,sources.name AS source_name
                FROM sources JOIN library_group_shares s ON s.library_item_id=sources.item_id
                JOIN user_group g ON g.user_group_id=s.user_group_id ORDER BY g.name,sources.item_id""",
                (item_id, current.owner_user_id),
            ).fetchall()
        return {"groups": [dict(row) for row in groups], "grants": [dict(row) for row in grants]}

    def share_group(
        self, user_id: int, item_id: str, group_id: str, permission: str | None
    ) -> None:
        with self._db.transaction() as conn:
            if not self._locked(conn, user_id, item_id).can_share:
                raise PermissionError
            if permission is None:
                conn.execute(
                    "DELETE FROM library_group_shares WHERE library_item_id=? AND user_group_id=?",
                    (item_id, group_id),
                )
            elif not conn.execute(
                "INSERT INTO library_group_shares(library_item_id,user_group_id,permission) "
                "SELECT ?, user_group_id, ? FROM user_group WHERE user_group_id=? AND enabled=1 "
                "ON CONFLICT(library_item_id,user_group_id) DO UPDATE SET permission=excluded.permission RETURNING user_group_id",
                (item_id, permission, group_id),
            ).fetchone():
                raise ValueError("inactive group")

    def shares(self, user_id: int, item_id: str) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            current = self._get(conn, user_id, item_id)
            if current is None:
                raise LookupError("library item missing")
            if not current.can_share:
                raise PermissionError("share manager required")
            rows = conn.execute(
                self._SOURCES
                + """                SELECT u.id AS user_id, u.username, COALESCE(u.display_name, u.username) AS display_name,
                    CASE WHEN a.user_id IS NOT NULL THEN 'admin' ELSE s.permission END AS permission, sources.item_id AS source_id, sources.name AS source_name
                FROM sources JOIN library_shares s ON s.library_item_id = sources.item_id
                LEFT JOIN library_space_admins a ON a.library_item_id=s.library_item_id AND a.user_id=s.user_id
                JOIN users u ON u.id = s.user_id
                ORDER BY u.username, sources.item_id""",
                (item_id, current.owner_user_id),
            ).fetchall()
        return [dict(row) for row in rows]

    def share(self, user_id: int, item_id: str, target_id: int, permission: str | None) -> None:
        with self._db.transaction() as conn:
            current = self._locked(conn, user_id, item_id)
            if not current.can_share or target_id in (user_id, current.owner_user_id):
                raise PermissionError
            admin = conn.execute(
                "SELECT 1 FROM library_space_admins WHERE library_item_id=? AND user_id=?",
                (item_id, target_id),
            ).fetchone()
            if (admin or permission == "admin") and not (current.is_space and current.can_manage):
                raise PermissionError
            if admin and permission != "admin":
                conn.execute(
                    "DELETE FROM library_space_admins WHERE library_item_id=? AND user_id=?",
                    (item_id, target_id),
                )
                conn.execute(
                    "DELETE FROM library_invitations WHERE inviter_id=? AND library_item_id IN ("
                    + self._TREE
                    + "SELECT library_item_id FROM subtree)",
                    (target_id, item_id),
                )
            if permission is None or permission == "viewer":
                # Changing a direct grant must not be reversible with the old invitation.
                conn.execute(
                    "INSERT INTO library_invitation_uses(token_hash,user_id) "
                    "SELECT token_hash,? FROM library_invitations WHERE library_item_id=? "
                    "AND EXISTS (SELECT 1 FROM users WHERE id=?) ON CONFLICT DO NOTHING",
                    (target_id, item_id, target_id),
                )
            if permission is None:
                conn.execute(
                    "DELETE FROM library_shares WHERE library_item_id = ? AND user_id = ?",
                    (item_id, target_id),
                )
            else:
                conn.execute(
                    "INSERT INTO library_shares(library_item_id, user_id, permission) VALUES (?, ?, ?) "
                    "ON CONFLICT (library_item_id, user_id) DO UPDATE SET permission = excluded.permission",
                    (item_id, target_id, "editor" if permission == "admin" else permission),
                )
            if permission == "admin":
                conn.execute(
                    "INSERT INTO library_space_admins(library_item_id,user_id) VALUES (?,?) ON CONFLICT DO NOTHING",
                    (item_id, target_id),
                )

    def usage(self, user_id: int) -> dict[str, int]:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT COALESCE(SUM(size_bytes), 0) AS used_bytes, "
                "COALESCE(SUM(CASE WHEN kind = 'file' THEN 1 ELSE 0 END), 0) AS file_count, "
                "COALESCE(SUM(CASE WHEN kind = 'folder' THEN 1 ELSE 0 END), 0) AS folder_count "
                "FROM library_items WHERE owner_user_id = ?",
                (user_id,),
            ).fetchone()
        return {key: int(row[key]) for key in ("used_bytes", "file_count", "folder_count")}
