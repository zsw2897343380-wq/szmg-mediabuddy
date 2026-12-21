"""Project plan metadata and atomic activity records."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from octop.infra.db.pool import DatabasePool
from octop.infra.db.project_events import VISIBLE_EVENT, project_event
from octop.infra.db.repos._base import DbRow, map_rows, now_ts, sql_in_placeholders
from octop.infra.db.repos.library import LibraryItemRow
from octop.infra.utils.ulid import new_ulid

# Walk upwards from the requested node. A moved child immediately loses its
# former folder grant. No project access is added to the personal library.
_BOUND = """WITH RECURSIVE ancestors(item_id, parent_id) AS (
    SELECT library_item_id, parent_id FROM library_items
    WHERE library_item_id=? AND deleted_at IS NULL
    UNION
    SELECT p.library_item_id, p.parent_id FROM library_items p
    JOIN ancestors a ON p.library_item_id=a.parent_id WHERE p.deleted_at IS NULL
), allowed AS (
    SELECT 1 FROM ancestors a JOIN project_library b ON b.library_item_id=a.item_id
    WHERE b.project_id=?
) """


@dataclass(frozen=True)
class ProjectPlanRow:
    id: str
    project_id: str
    creator_user_id: int | None
    creator_name: str
    title: str
    description: str
    status: str
    due_date: str | None
    assignee_id: int | None
    version: int
    created_at: int
    updated_at: int

    @classmethod
    def from_row(cls, row: DbRow) -> ProjectPlanRow:
        return cls(
            id=str(row["plan_id"]),
            project_id=str(row["project_id"]),
            creator_user_id=int(row["creator_user_id"])
            if row["creator_user_id"] is not None
            else None,
            creator_name=str(row["creator_name"]),
            title=str(row["title"]),
            description=str(row["description"]),
            status=str(row["status"]),
            due_date=str(row["due_date"]) if row["due_date"] else None,
            assignee_id=row["assignee_id"],
            version=int(row["version"]),
            created_at=int(row["created_at"]),
            updated_at=int(row["updated_at"]),
        )


@dataclass(frozen=True)
class ProjectActivityRow:
    id: str
    plan_id: str
    actor_name: str
    action: str
    title: str
    status: str
    created_at: int

    @classmethod
    def from_row(cls, row: DbRow) -> ProjectActivityRow:
        return cls(
            id=str(row["activity_id"]),
            plan_id=str(row["plan_id"]),
            actor_name=str(row["actor_name"]),
            action=str(row["action"]),
            title=str(row["title"]),
            status=str(row["status"]),
            created_at=int(row["created_at"]),
        )


class ProjectRepo:
    def __init__(self, db: DatabasePool) -> None:
        self._db = db

    def pin(self, pid: str, uid: int, pinned: bool) -> None:
        with self._db.transaction() as conn:
            if pinned:
                conn.execute(
                    "INSERT INTO project_pins(project_id,user_id,pinned_at) VALUES (?,?,?) "
                    "ON CONFLICT(project_id,user_id) DO NOTHING",
                    (pid, uid, new_ulid()),
                )
            else:
                conn.execute(
                    "DELETE FROM project_pins WHERE project_id=? AND user_id=?", (pid, uid)
                )

    def catalog_entry(self, pid: str, uid: int) -> tuple[str | None, str | None]:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT (SELECT role FROM project_members WHERE project_id=? AND user_id=?) AS role,"
                "(SELECT pinned_at FROM project_pins WHERE project_id=? AND user_id=?) AS pinned_at",
                (pid, uid, pid, uid),
            ).fetchone()
        return row["role"], row["pinned_at"]

    def set_archived(self, pid: str, uid: int, archived: bool, admin: bool) -> bool:
        with self._db.transaction() as conn:
            self._lock_project(conn, pid)
            row = conn.execute(
                "UPDATE agents SET archived=? WHERE agent_id=? AND kind='project' AND enabled=1 "
                "AND archived<>? AND (?=1 OR user_id=? OR EXISTS (SELECT 1 FROM project_members "
                "WHERE project_id=? AND user_id=? AND role='admin')) RETURNING agent_id",
                (int(archived), pid, int(archived), int(admin), uid, pid, uid),
            ).fetchone()
            if row:
                project_event(conn, pid, uid, "config", "archive" if archived else "restore")
            return bool(row)

    def bind_library(self, project_id: str, item_id: str, owner_id: int) -> bool:
        with self._db.transaction() as conn:
            result = conn.execute(
                "INSERT INTO project_library(project_id, library_item_id) "
                "SELECT ?, library_item_id FROM library_items "
                "WHERE library_item_id=? AND owner_user_id=? AND deleted_at IS NULL "
                "ON CONFLICT(project_id,library_item_id) DO NOTHING",
                (project_id, item_id, owner_id),
            )
            if result.rowcount:
                project_event(conn, project_id, owner_id, "file", "bind", item_id)
                return True
            return (
                conn.execute(
                    "SELECT 1 FROM project_library p JOIN library_items l ON p.library_item_id=l.library_item_id WHERE p.project_id=? AND l.library_item_id=? AND l.owner_user_id=? AND l.deleted_at IS NULL",
                    (project_id, item_id, owner_id),
                ).fetchone()
                is not None
            )

    def unbind_library(self, project_id: str, item_id: str, actor: int) -> None:
        with self._db.transaction() as conn:
            changed = conn.execute(
                "DELETE FROM project_library WHERE project_id=? AND library_item_id=?",
                (project_id, item_id),
            )

            if changed.rowcount:
                project_event(conn, project_id, actor, "file", "unbind", item_id)

    def submit_asset(
        self, project_id: str, actor: int, item: LibraryItemRow, version: str, content: bytes
    ) -> None:
        asset = new_ulid()
        ts = now_ts()
        with self._db.transaction() as conn:
            self._lock_project(conn, project_id)
            row = conn.execute(
                """INSERT INTO project_assets(asset_id,project_id,source_item,source_version,name,name_key,mime_type,size_bytes,created_at,updated_at)
            SELECT ?,?,library_item_id,?,name,name_key,mime_type,?,?,? FROM library_items WHERE library_item_id=? AND owner_user_id=? AND deleted_at IS NULL
            ON CONFLICT DO NOTHING RETURNING asset_id""",
                (asset, project_id, version, len(content), ts, ts, item.id, actor),
            ).fetchone()
            if not row:
                raise FileExistsError
            conn.execute(
                "INSERT INTO library_versions(version_id,asset_id,revision,author_id,created_at,origin,size_bytes,payload) VALUES (?,?,1,?,?,'submission',?,?)",
                (new_ulid(), asset, actor, ts, len(content), content),
            )

            project_event(conn, project_id, actor, "file", "submitFile", asset, item.name)

    def _lock_project(self, conn: Any, pid: str) -> None:
        if self._db.dialect == "postgresql":
            conn.execute("SELECT id FROM agents WHERE agent_id=? FOR UPDATE", (pid,))

    def write_asset(
        self,
        pid: str,
        actor: int,
        asset: str | None,
        parent: str | None,
        name: str,
        mime: str = "",
        content: bytes | None = None,
    ) -> str:
        with self._db.transaction() as conn:
            self._lock_project(conn, pid)
            cursor = parent
            while cursor:
                if cursor == asset:
                    raise ValueError
                node = conn.execute(
                    "SELECT l.parent_id FROM project_asset_locations l JOIN project_assets a ON a.asset_id=l.asset_id WHERE a.project_id=? AND l.asset_id=? AND l.kind='folder'",
                    (pid, cursor),
                ).fetchone()
                if not node:
                    raise ValueError
                cursor = node["parent_id"]
            key = (parent + "/" if parent else "") + name.casefold()
            ts = now_ts()
            if asset:
                if conn.execute(
                    "SELECT 1 FROM project_assets WHERE project_id=? AND name_key=? AND asset_id<>?",
                    (pid, key, asset),
                ).fetchone():
                    raise FileExistsError
                if not conn.execute(
                    "UPDATE project_assets SET name=?,name_key=?,mime_type=?,updated_at=? WHERE project_id=? AND asset_id=? RETURNING asset_id",
                    (name, key, mime, ts, pid, asset),
                ).fetchone():
                    raise LookupError
                conn.execute(
                    "INSERT INTO project_asset_locations(asset_id,parent_id,kind) VALUES(?,?,'file') ON CONFLICT(asset_id) DO UPDATE SET parent_id=excluded.parent_id",
                    (asset, parent),
                )
                project_event(conn, pid, actor, "file", "move", asset, name)
                return asset
            asset = new_ulid()
            if not conn.execute(
                """INSERT INTO project_assets(asset_id,project_id,source_item,source_version,name,name_key,mime_type,size_bytes,created_at,updated_at)
                VALUES(?,?,'','',?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING asset_id""",
                (asset, pid, name, key, mime, len(content or b""), ts, ts),
            ).fetchone():
                raise FileExistsError
            conn.execute(
                "INSERT INTO project_asset_locations(asset_id,parent_id,kind) VALUES(?,?,?)",
                (asset, parent, "folder" if content is None else "file"),
            )
            if content is not None:
                conn.execute(
                    "INSERT INTO library_versions(version_id,asset_id,revision,author_id,created_at,origin,size_bytes,payload) VALUES (?,?,1,?,?,'upload',?,?)",
                    (new_ulid(), asset, actor, ts, len(content), content),
                )
            project_event(
                conn, pid, actor, "file", "upload" if content is not None else "folder", asset, name
            )
            return asset

    def delete_asset(self, pid: str, asset: str, actor: int) -> None:
        with self._db.transaction() as conn:
            self._lock_project(conn, pid)
            if not conn.execute(
                "SELECT 1 FROM project_assets WHERE project_id=? AND asset_id=?", (pid, asset)
            ).fetchone():
                raise LookupError
            if conn.execute(
                "SELECT 1 FROM project_asset_locations WHERE parent_id=?", (asset,)
            ).fetchone():
                raise ValueError
            if conn.execute(
                "SELECT 1 FROM project_task_reviews WHERE asset_id=?", (asset,)
            ).fetchone():
                raise PermissionError
            deleted = conn.execute(
                "DELETE FROM project_assets WHERE project_id=? AND asset_id=? RETURNING name",
                (pid, asset),
            ).fetchone()
            project_event(conn, pid, actor, "file", "removeFile", asset, deleted["name"])

    def assets(self, project_id: str, item_id: str | None = None) -> list[LibraryItemRow]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT a.*,l.parent_id,COALESCE(l.kind,'file') AS kind FROM project_assets a LEFT JOIN project_asset_locations l ON a.asset_id=l.asset_id WHERE a.project_id=?"
                + (" AND a.asset_id=?" if item_id else "")
                + " ORDER BY name_key",
                (project_id, item_id) if item_id else (project_id,),
            ).fetchall()
        return [
            LibraryItemRow(
                id=r["asset_id"],
                owner_user_id=0,
                parent_id=r["parent_id"],
                name=r["name"],
                kind=r["kind"],
                mime_type=r["mime_type"],
                size_bytes=r["size_bytes"],
                favorite=False,
                created_at=r["created_at"],
                updated_at=r["updated_at"],
                project_owned=True,
                can_manage=False,
                can_edit=False,
                can_delete=False,
            )
            for r in rows
        ]

    def library_items(self, project_id: str, parent_id: str | None) -> list[LibraryItemRow]:
        if parent_id is None:
            sql = (
                "SELECT i.* FROM library_items i JOIN project_library b "
                "ON b.library_item_id=i.library_item_id WHERE b.project_id=?"
            )
            args = [project_id]
        else:
            sql = _BOUND + (
                "SELECT i.* FROM library_items i WHERE i.parent_id=? "
                "AND EXISTS (SELECT 1 FROM allowed)"
            )
            args = [parent_id, project_id, parent_id]
        with self._db.connect() as conn:
            rows = conn.execute(
                sql + " AND i.deleted_at IS NULL ORDER BY i.kind DESC,i.name_key,i.library_item_id",
                args,
            ).fetchall()
        return [a for a in self.assets(project_id) if a.parent_id == parent_id] + map_rows(
            rows, LibraryItemRow
        )

    def search_library(
        self, project_id: str, query: str, offset: int, limit: int
    ) -> list[LibraryItemRow]:
        escaped = query.casefold().replace("!", "!!").replace("%", "!%").replace("_", "!_")
        with self._db.connect() as conn:
            rows = conn.execute(
                """WITH RECURSIVE accessible(item_id) AS (
                    SELECT i.library_item_id FROM library_items i JOIN project_library b
                    ON b.library_item_id=i.library_item_id WHERE b.project_id=? AND i.deleted_at IS NULL
                    UNION SELECT i.library_item_id FROM library_items i JOIN accessible a
                    ON i.parent_id=a.item_id WHERE i.deleted_at IS NULL
                ) SELECT i.* FROM library_items i JOIN accessible a ON i.library_item_id=a.item_id
                WHERE i.kind='file' AND i.name_key LIKE ? ESCAPE '!'
                ORDER BY i.updated_at DESC,i.library_item_id DESC LIMIT ?""",
                (project_id, "%" + escaped + "%", limit + offset),
            ).fetchall()
        hits = map_rows(rows, LibraryItemRow) + [
            a
            for a in self.assets(project_id)
            if a.kind == "file" and query.casefold() in a.name.casefold()
        ]
        return sorted(hits, key=lambda a: (a.updated_at, a.id), reverse=True)[
            offset : offset + limit
        ]

    def library_file(self, project_id: str, item_id: str) -> LibraryItemRow | None:
        with self._db.connect() as conn:
            row = conn.execute(
                _BOUND + "SELECT * FROM library_items WHERE library_item_id=? AND kind='file' "
                "AND EXISTS (SELECT 1 FROM allowed)",
                (item_id, project_id, item_id),
            ).fetchone()
        if row:
            return LibraryItemRow.from_row(row)
        assets = self.assets(project_id, item_id)
        return assets[0] if assets and assets[0].kind == "file" else None

    def create_invite(
        self, project_id: str, inviter: int, digest: str, role: str, mode: str, expires: int
    ) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "DELETE FROM project_invitations WHERE project_id=? AND expires_at<=?",
                (project_id, now_ts()),
            )
            conn.execute(
                "INSERT INTO project_invitations(token_hash,project_id,inviter_id,role,mode,expires_at) VALUES (?,?,?,?,?,?)",
                (digest, project_id, inviter, role, mode, expires),
            )

            project_event(conn, project_id, inviter, "member", "invite", managers=True)

    def revoke_invites(self, project_id: str, actor: int) -> None:
        with self._db.transaction() as conn:
            if conn.execute(
                "DELETE FROM project_invitations WHERE project_id=?", (project_id,)
            ).rowcount:
                project_event(conn, project_id, actor, "member", "revoke", managers=True)

    def invitation(
        self, project_id: str, digest: str, uid: int, submit: bool
    ) -> dict[str, Any] | None:
        with self._db.transaction() as conn:
            if submit:
                # Serialize joins with membership removal and other submissions.
                conn.execute(
                    "UPDATE project_invitations SET role=role WHERE project_id=?", (project_id,)
                )
            row = conn.execute(
                "SELECT i.role,i.mode,i.expires_at,COALESCE(NULLIF(u.display_name,''),u.username) AS inviter,"
                "a.name AS project_name,a.user_id AS owner_id,r.state,"
                "(SELECT COUNT(*) FROM project_members WHERE project_id=i.project_id) + 1 AS member_count,"
                "(SELECT role FROM project_members WHERE project_id=i.project_id AND user_id=?) AS current_role "
                "FROM project_invitations i JOIN users u ON i.inviter_id=u.id JOIN agents a ON i.project_id=a.agent_id "
                "LEFT JOIN project_join_requests r ON r.token_hash=i.token_hash AND r.user_id=? "
                "WHERE i.project_id=? AND i.token_hash=? AND i.expires_at>? AND a.enabled=1 AND a.archived=0 AND a.kind='project'",
                (uid, uid, project_id, digest, now_ts()),
            ).fetchone()
            if not row or row["state"] == "removed":
                return None
            result = dict(row)
            if row["owner_id"] == uid or row["current_role"]:
                result["state"] = "joined"
            elif row["mode"] == "approval" and not row["state"]:
                pending = conn.execute(
                    "SELECT i.role FROM project_join_requests r JOIN project_invitations i "
                    "ON i.token_hash=r.token_hash WHERE i.project_id=? AND r.user_id=? "
                    "AND r.state='pending' AND i.expires_at>?",
                    (project_id, uid, now_ts()),
                ).fetchone()
                if pending:
                    result["state"] = "pending"
                    result["role"] = pending["role"]
                elif submit:
                    conn.execute(
                        "INSERT INTO project_join_requests(token_hash,user_id,state,requested_at) VALUES(?,?,'pending',?)",
                        (digest, uid, now_ts()),
                    )
                    project_event(conn, project_id, uid, "member", "apply", managers=True)
                    result["state"] = "pending"
            elif submit and not row["state"]:
                conn.execute(
                    "INSERT INTO project_members(project_id,user_id,role) VALUES(?,?,?) ON CONFLICT(project_id,user_id) DO NOTHING",
                    (project_id, uid, row["role"]),
                )
                project_event(conn, project_id, uid, "member", "join")
                result["state"] = "joined"
                result["member_count"] += 1
            return result

    def pending_applications(self, project_id: str) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT r.user_id,u.username,u.display_name,r.requested_at,i.role,i.token_hash AS invitation_id "
                "FROM project_join_requests r JOIN project_invitations i ON r.token_hash=i.token_hash "
                "JOIN users u ON u.id=r.user_id "
                "LEFT JOIN project_members m ON m.project_id=i.project_id AND m.user_id=r.user_id "
                "WHERE i.project_id=? AND r.state='pending' AND i.expires_at>? "
                "AND m.user_id IS NULL AND u.disabled=0 ORDER BY r.requested_at,r.user_id",
                (project_id, now_ts()),
            ).fetchall()
        return [dict(r) for r in rows]

    def review_application(
        self, project_id: str, uid: int, digest: str, approve: bool, actor: int
    ) -> bool:
        with self._db.transaction() as conn:
            changed = conn.execute(
                "UPDATE project_join_requests SET state=? WHERE user_id=? AND token_hash=? AND state='pending' "
                "AND EXISTS (SELECT 1 FROM project_invitations WHERE project_id=? AND token_hash=? "
                "AND expires_at>? AND mode='approval') AND EXISTS (SELECT 1 FROM users WHERE id=? AND disabled=0) "
                "AND NOT EXISTS (SELECT 1 FROM project_members WHERE project_id=? AND user_id=?)",
                (
                    "joined" if approve else "rejected",
                    uid,
                    digest,
                    project_id,
                    digest,
                    now_ts(),
                    uid,
                    project_id,
                    uid,
                ),
            )
            if changed.rowcount != 1:
                return False
            if approve:
                conn.execute(
                    "INSERT INTO project_members(project_id,user_id,role) "
                    "SELECT project_id,?,role FROM project_invitations WHERE token_hash=? AND project_id=? "
                    "ON CONFLICT(project_id,user_id) DO NOTHING",
                    (uid, digest, project_id),
                )
            name = conn.execute("SELECT username FROM users WHERE id=?", (uid,)).fetchone()[
                "username"
            ]
            project_event(
                conn,
                project_id,
                actor,
                "member",
                "approve" if approve else "reject",
                label=name,
                managers=not approve,
                direct=[uid],
            )
            return True

    def members(self, project_id: str) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT m.user_id, u.username, u.display_name, m.role FROM project_members m "
                "JOIN users u ON u.id=m.user_id WHERE m.project_id=? ORDER BY u.username",
                (project_id,),
            ).fetchall()
        return [dict(row) for row in rows]

    def member_role(self, project_id: str, user_id: int) -> str | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT role FROM project_members WHERE project_id=? AND user_id=?",
                (project_id, user_id),
            ).fetchone()
        return str(row["role"]) if row else None

    def has_members(self, project_id: str) -> bool:
        with self._db.connect() as conn:
            return (
                conn.execute(
                    "SELECT 1 FROM project_members WHERE project_id=? LIMIT 1", (project_id,)
                ).fetchone()
                is not None
            )

    def share_task(
        self, project_id: str, thread_id: str, author: int, recipients: set[int]
    ) -> bool:
        with self._db.transaction() as conn:
            changed = conn.execute(
                "UPDATE threads SET contributed=0 WHERE thread_id=? AND agent_id=? AND user_id=?",
                (thread_id, project_id, author),
            )
            if changed.rowcount != 1:
                return False
            conn.execute("DELETE FROM project_task_members WHERE thread_id=?", (thread_id,))
            for recipient in recipients:
                conn.execute(
                    "INSERT INTO project_task_members(thread_id,user_id) VALUES (?,?)",
                    (thread_id, recipient),
                )
            project_event(conn, project_id, author, "task", "share", thread_id, direct=recipients)
            return True

    def returned_to(self, pid: str, asset: str, uid: int) -> bool:
        """A reviewer can send the same file back to an active task author or contributor."""
        with self._db.connect() as conn:
            return (
                conn.execute(
                    """SELECT 1 FROM project_task_reviews r
              JOIN project_task_log l ON l.thread_id=r.thread_id AND l.revision=r.revision
              JOIN threads t ON t.thread_id=r.thread_id
              JOIN project_members m ON m.project_id=t.agent_id AND m.user_id=r.submitter
              WHERE t.agent_id=? AND r.asset_id=? AND r.submitter=? AND m.role='editor' AND l.action='return'
              AND (t.user_id=? OR EXISTS (SELECT 1 FROM project_task_roles p WHERE p.thread_id=t.thread_id AND p.user_id=?))
              AND NOT EXISTS (SELECT 1 FROM project_task_reviews newer WHERE newer.thread_id=r.thread_id AND newer.revision>r.revision)
              LIMIT 1""",
                    (pid, asset, uid, uid, uid),
                ).fetchone()
                is not None
            )

    def review_history(self, tid: str) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            return [
                dict(r)
                for r in conn.execute(
                    """SELECT r.*,v.revision AS number,a.name,l.action,l.details,l.created_at,l.actor
                FROM project_task_reviews r JOIN project_task_log l ON r.thread_id=l.thread_id AND r.revision=l.revision
                JOIN project_assets a ON r.asset_id=a.asset_id JOIN library_versions v ON r.version_id=v.version_id
                WHERE r.thread_id=? ORDER BY r.revision DESC""",
                    (tid,),
                ).fetchall()
            ]

    def record_review(
        self,
        pid: str,
        tid: str,
        rev: int,
        actor: str,
        action: str,
        details: str,
        asset: str,
        version: str,
        submitter: int,
        reviewer: int,
    ) -> None:
        with self._db.transaction() as conn:
            self._lock_project(conn, pid)
            self._record(conn, tid, rev, actor, action, details)
            if not conn.execute(
                """INSERT INTO project_task_reviews(thread_id,revision,asset_id,version_id,submitter,reviewer)
                SELECT ?,?,a.asset_id,v.version_id,?,? FROM project_assets a JOIN library_versions v ON a.asset_id=v.asset_id
                WHERE a.project_id=? AND a.asset_id=? AND v.version_id=? RETURNING revision""",
                (tid, rev + 1, submitter, reviewer, pid, asset, version),
            ).fetchone():
                raise LookupError

            project_event(
                conn,
                pid,
                actor,
                "review",
                action,
                tid,
                self._version_label(conn, version),
                direct=[reviewer, submitter],
            )

    @staticmethod
    def _version_label(conn: Any, version: str) -> str:
        row = conn.execute(
            "SELECT a.name,v.revision FROM project_assets a JOIN library_versions v ON a.asset_id=v.asset_id WHERE v.version_id=?",
            (version,),
        ).fetchone()
        return f"{row['name']} · V{row['revision']}"

    def task_badges(self, pid: str, tids: list[str]) -> dict[str, dict[str, Any]]:
        if not tids:
            return {}
        with self._db.connect() as conn:
            rows = conn.execute(
                f"""SELECT t.thread_id,u.username AS lead_name,
                (SELECT l.action FROM project_task_reviews r JOIN project_task_log l
                 ON r.thread_id=l.thread_id AND r.revision=l.revision
                 WHERE r.thread_id=t.thread_id ORDER BY r.revision DESC LIMIT 1) AS review_status
                FROM threads t LEFT JOIN project_task_roles p ON t.thread_id=p.thread_id AND p.role='lead'
                LEFT JOIN users u ON p.user_id=u.id
                WHERE t.agent_id=? AND t.thread_id IN ({sql_in_placeholders(len(tids))})""",
                (pid, *tids),
            ).fetchall()
        return {
            r["thread_id"]: {"lead_name": r["lead_name"], "review_status": r["review_status"]}
            for r in rows
        }

    def task_log(self, tid: str) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            return [
                dict(r)
                for r in conn.execute(
                    "SELECT revision,actor,action,details,created_at FROM project_task_log WHERE thread_id=? ORDER BY revision DESC",
                    (tid,),
                ).fetchall()
            ]

    @staticmethod
    def _record(conn: Any, tid: str, rev: int, actor: str, action: str, details: str) -> None:
        if not conn.execute(
            "INSERT INTO project_task_log(thread_id,revision,actor,action,details,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING revision",
            (tid, rev + 1, actor, action, details, now_ts()),
        ).fetchone():
            raise FileExistsError

    def assign(
        self,
        pid: str,
        tid: str,
        rev: int,
        actor: str,
        action: str,
        details: str,
        lead: int | None,
        peers: set[int],
    ) -> None:
        with self._db.transaction() as conn:
            self._lock_project(conn, pid)
            self._record(conn, tid, rev, actor, action, details)
            if action == "brief":
                project_event(conn, pid, actor, "task", action, tid)
                return
            conn.execute("DELETE FROM project_task_roles WHERE thread_id=?", (tid,))
            for uid in peers | ({lead} if lead else set()):
                if not conn.execute(
                    """INSERT INTO project_task_roles(thread_id,user_id,role)
                    SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM agents WHERE agent_id=? AND user_id=?)
                    OR EXISTS (SELECT 1 FROM project_members WHERE project_id=? AND user_id=? AND role IN ('editor','admin'))
                    RETURNING thread_id""",
                    (tid, uid, "lead" if uid == lead else "collaborator", pid, uid, pid, uid),
                ).fetchone():
                    raise FileExistsError

            assigned = peers | ({lead} if lead else set())
            names = [
                row["username"]
                for row in conn.execute(
                    "SELECT u.username FROM project_task_roles r JOIN users u ON u.id=r.user_id WHERE r.thread_id=? ORDER BY r.role DESC,u.username",
                    (tid,),
                ).fetchall()
            ]
            project_event(conn, pid, actor, "task", action, tid, ", ".join(names), direct=assigned)

    def set_member(self, project_id: str, user_id: int, role: str | None, actor: int) -> None:
        with self._db.transaction() as conn:
            self._lock_project(conn, project_id)
            old = conn.execute(
                "SELECT role FROM project_members WHERE project_id=? AND user_id=?",
                (project_id, user_id),
            ).fetchone()
            if role is None:
                conn.execute(
                    "DELETE FROM project_pins WHERE project_id=? AND user_id=?",
                    (project_id, user_id),
                )
                conn.execute(
                    "DELETE FROM project_event_inbox WHERE user_id=? AND event_id IN (SELECT event_id FROM project_events WHERE project_id=?)",
                    (user_id, project_id),
                )
            if role in (None, "viewer"):
                removed = conn.execute(
                    "DELETE FROM project_task_roles WHERE user_id=? AND thread_id IN (SELECT thread_id FROM threads WHERE agent_id=?) RETURNING thread_id",
                    (user_id, project_id),
                ).fetchall()
                for item in removed:
                    tid = item["thread_id"]
                    rev = conn.execute(
                        "SELECT COALESCE(MAX(revision),0) AS rev FROM project_task_log WHERE thread_id=?",
                        (tid,),
                    ).fetchone()["rev"]
                    self._record(conn, tid, rev, "", "revoke", str(user_id))
            if role != "admin":
                # A departing/demoted manager can no longer revoke their own grants.
                conn.execute(
                    "DELETE FROM project_library WHERE project_id=? AND library_item_id IN "
                    "(SELECT library_item_id FROM library_items WHERE owner_user_id=?)",
                    (project_id, user_id),
                )
                conn.execute(
                    "DELETE FROM project_invitations WHERE project_id=? AND inviter_id=?",
                    (project_id, user_id),
                )
            if role is None:
                conn.execute(
                    "INSERT INTO project_join_requests(token_hash,user_id,state,requested_at) "
                    "SELECT token_hash,?,'removed',? FROM project_invitations WHERE project_id=? "
                    "ON CONFLICT(token_hash,user_id) DO UPDATE SET state='removed'",
                    (user_id, now_ts(), project_id),
                )
                conn.execute(
                    "DELETE FROM project_task_members WHERE user_id=? AND thread_id IN "
                    "(SELECT thread_id FROM threads WHERE agent_id=?)",
                    (user_id, project_id),
                )
                conn.execute(
                    "DELETE FROM project_members WHERE project_id=? AND user_id=?",
                    (project_id, user_id),
                )
            else:
                conn.execute(
                    "INSERT INTO project_members(project_id,user_id,role) VALUES (?,?,?) "
                    "ON CONFLICT(project_id,user_id) DO UPDATE SET role=excluded.role",
                    (project_id, user_id, role),
                )

            if (old["role"] if old else None) != role:
                name = conn.execute("SELECT username FROM users WHERE id=?", (user_id,)).fetchone()[
                    "username"
                ]
                project_event(
                    conn,
                    project_id,
                    actor,
                    "member",
                    role or ("leaveProject" if actor == user_id else "removeMember"),
                    label=name,
                    direct=[user_id],
                )

    def propose_plan(
        self, pid: str, uid: int, plan_id: str | None, version: int | None, content: str
    ) -> str:
        cid = new_ulid()
        with self._db.transaction() as conn:
            conn.execute(
                "INSERT INTO project_plan_changes(change_id, project_id, user_id, plan_id, base_version, content, created_at) VALUES (?,?,?,?,?,?,?)",
                (cid, pid, uid, plan_id, version, content, now_ts()),
            )
        return cid

    def plan_change(self, pid: str, uid: int, cid: str) -> dict[str, Any] | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM project_plan_changes WHERE project_id=? AND user_id=? AND change_id=?",
                (pid, uid, cid),
            ).fetchone()
            return dict(row) if row else None

    @staticmethod
    def _consume_change(conn: Any, pid: str, uid: int, cid: str) -> None:
        if not conn.execute(
            "DELETE FROM project_plan_changes WHERE project_id=? AND user_id=? AND change_id=? RETURNING change_id",
            (pid, uid, cid),
        ).fetchone():
            raise LookupError

    def cancel_change(self, pid: str, uid: int, cid: str) -> None:
        with self._db.transaction() as conn:
            self._consume_change(conn, pid, uid, cid)

    def get(self, project_id: str, plan_id: str) -> ProjectPlanRow | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM project_plans WHERE project_id = ? AND plan_id = ?",
                (project_id, plan_id),
            ).fetchone()
        return ProjectPlanRow.from_row(row) if row is not None else None

    def list_plans(
        self, project_id: str, status: str | None, limit: int, offset: int
    ) -> tuple[list[ProjectPlanRow], int]:
        where = "project_id = ?"
        params: list[object] = [project_id]
        if status:
            where += " AND status = ?"
            params.append(status)
        with self._db.connect() as conn:
            total = int(
                conn.execute(
                    f"SELECT COUNT(*) AS n FROM project_plans WHERE {where}", params
                ).fetchone()["n"]
            )
            rows = conn.execute(
                f"SELECT * FROM project_plans WHERE {where} "
                "ORDER BY created_at DESC, plan_id DESC LIMIT ? OFFSET ?",
                [*params, limit, offset],
            ).fetchall()
        return map_rows(rows, ProjectPlanRow), total

    @staticmethod
    def _activity(
        conn: Any, row: ProjectPlanRow, actor_name: str, action: str, actor_id: int | None = None
    ) -> None:
        conn.execute(
            "INSERT INTO project_activities(activity_id, project_id, plan_id, actor_name, "
            "action, title, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (
                new_ulid(),
                row.project_id,
                row.id,
                actor_name,
                action,
                row.title,
                row.status,
                now_ts(),
            ),
        )

        project_event(
            conn,
            row.project_id,
            actor_id or actor_name,
            "plan",
            action,
            row.id,
            row.title,
            direct=[row.assignee_id] if row.assignee_id else [],
        )

    def create(
        self,
        project_id: str,
        creator_user_id: int,
        creator_name: str,
        *,
        title: str,
        description: str,
        status: str,
        due_date: str | None,
        assignee_id: int | None = None,
        change_id: str | None = None,
    ) -> ProjectPlanRow:
        ts = now_ts()
        with self._db.transaction() as conn:
            row = conn.execute(
                "INSERT INTO project_plans(plan_id, project_id, creator_user_id, creator_name, "
                "title, description, status, due_date, assignee_id, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *",
                (
                    new_ulid(),
                    project_id,
                    creator_user_id,
                    creator_name,
                    title,
                    description,
                    status,
                    due_date,
                    assignee_id,
                    ts,
                    ts,
                ),
            ).fetchone()
            result = ProjectPlanRow.from_row(row)
            if change_id:
                self._consume_change(conn, project_id, creator_user_id, change_id)
            self._activity(conn, result, creator_name, "created", creator_user_id)
        return result

    def update(
        self,
        project_id: str,
        plan_id: str,
        version: int,
        actor_name: str,
        *,
        actor_id: int | None = None,
        title: str,
        description: str,
        status: str,
        due_date: str | None,
        assignee_id: int | None = None,
        change_id: str | None = None,
    ) -> ProjectPlanRow | None:
        with self._db.transaction() as conn:
            row = conn.execute(
                "UPDATE project_plans SET title = ?, description = ?, status = ?, due_date = ?, assignee_id = ?, "
                "version = version + 1, updated_at = ? "
                "WHERE project_id = ? AND plan_id = ? AND version = ? RETURNING *",
                (
                    title,
                    description,
                    status,
                    due_date,
                    assignee_id,
                    now_ts(),
                    project_id,
                    plan_id,
                    version,
                ),
            ).fetchone()
            if row is None:
                return None
            result = ProjectPlanRow.from_row(row)
            if change_id:
                assert actor_id is not None
                self._consume_change(conn, project_id, actor_id, change_id)
            self._activity(conn, result, actor_name, "updated", actor_id)
        return result

    def delete(
        self,
        project_id: str,
        plan_id: str,
        version: int,
        actor_name: str,
        actor_id: int | None = None,
    ) -> bool:
        with self._db.transaction() as conn:
            row = conn.execute(
                "DELETE FROM project_plans WHERE project_id = ? AND plan_id = ? "
                "AND version = ? RETURNING *",
                (project_id, plan_id, version),
            ).fetchone()
            if row is None:
                return False
            self._activity(conn, ProjectPlanRow.from_row(row), actor_name, "deleted", actor_id)
        return True

    def activities(
        self, project_id: str, limit: int, offset: int
    ) -> tuple[list[ProjectActivityRow], int]:
        with self._db.connect() as conn:
            total = int(
                conn.execute(
                    "SELECT COUNT(*) AS n FROM project_activities WHERE project_id = ?",
                    (project_id,),
                ).fetchone()["n"]
            )
            rows = conn.execute(
                "SELECT * FROM project_activities WHERE project_id = ? "
                "ORDER BY created_at DESC, activity_id DESC LIMIT ? OFFSET ?",
                (project_id, limit, offset),
            ).fetchall()
        return map_rows(rows, ProjectActivityRow), total

    def discussion_asset(self, pid: str, version: str) -> str | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT a.asset_id FROM project_assets a JOIN library_versions v ON v.asset_id=a.asset_id WHERE a.project_id=? AND v.version_id=?",
                (pid, version),
            ).fetchone()
            return str(row["asset_id"]) if row else None

    _comment_scope = "project_id=? AND COALESCE(plan_id,'')=? AND COALESCE(version_id,'')=?"

    def comments(self, scope: tuple[str, str, str]) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT comment_id,parent_id,author_id,author,body,mentions,paragraph,excerpt,filename,created_at,resolved_by, "
                "(SELECT anchor FROM project_annotations a WHERE a.comment_id=project_comments.comment_id) AS anchor FROM project_comments WHERE "
                + self._comment_scope
                + " ORDER BY id",
                scope,
            ).fetchall()
        return [dict(row) for row in rows]

    def comment_file(self, scope: tuple[str, str, str], cid: str) -> tuple[str, bytes] | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT filename,payload FROM project_comments WHERE "
                + self._comment_scope
                + " AND comment_id=? AND filename IS NOT NULL",
                (*scope, cid),
            ).fetchone()
            return (row["filename"], bytes(row["payload"])) if row else None

    def add_comment(
        self,
        scope: tuple[str, str, str],
        parent: str | None,
        uid: int,
        author: str,
        body: str,
        mentions: str,
        paragraph: int | None,
        excerpt: str,
        filename: str | None,
        data: bytes | None,
        anchor: str | None,
        mention_ids: list[int],
    ) -> str | None:
        pid, plan, version = scope
        with self._db.transaction() as conn:
            self._lock_project(conn, pid)
            if (
                parent
                and not conn.execute(
                    "SELECT 1 FROM project_comments WHERE "
                    + self._comment_scope
                    + " AND comment_id=? AND parent_id IS NULL AND resolved_by IS NULL",
                    (*scope, parent),
                ).fetchone()
            ):
                return None
            cid = new_ulid()
            conn.execute(
                """INSERT INTO project_comments(comment_id,project_id,plan_id,version_id,parent_id,author_id,author,body,mentions,paragraph,excerpt,filename,payload,created_at)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    cid,
                    pid,
                    plan or None,
                    version or None,
                    parent,
                    uid,
                    author,
                    body,
                    mentions,
                    paragraph,
                    excerpt,
                    filename,
                    data,
                    now_ts(),
                ),
            )
            if anchor:
                conn.execute(
                    "INSERT INTO project_annotations(comment_id,anchor) VALUES(?,?)", (cid, anchor)
                )
            direct = set(mention_ids)
            if parent:
                author_id = conn.execute(
                    "SELECT author_id FROM project_comments WHERE comment_id=?", (parent,)
                ).fetchone()["author_id"]
                if author_id:
                    direct.add(author_id)
            project_event(
                conn,
                pid,
                uid,
                "comment",
                "reply" if parent else "annotate" if anchor else "post",
                version or plan or pid,
                self._version_label(conn, version) if version else "",
                root=parent or cid,
                direct=direct,
            )
            return cid

    def resolve_comment(
        self, scope: tuple[str, str, str], cid: str, actor: int, manager: bool, resolver: str | None
    ) -> bool:
        with self._db.transaction() as conn:
            self._lock_project(conn, scope[0])
            changed = (
                conn.execute(
                    "UPDATE project_comments SET resolved_by=? WHERE "
                    + self._comment_scope
                    + " AND comment_id=? AND parent_id IS NULL"
                    + ("" if manager else " AND author_id=?")
                    + " RETURNING comment_id",
                    (resolver, *scope, cid) if manager else (resolver, *scope, cid, actor),
                ).fetchone()
                is not None
            )
            if changed:
                project_event(
                    conn,
                    scope[0],
                    actor,
                    "comment",
                    "resolve" if resolver else "reopen",
                    scope[2] or scope[1] or scope[0],
                    root=cid,
                )
            return changed

    def comment_previews(self, pid: str) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            rows = conn.execute(
                """WITH threads AS (
                    SELECT COALESCE(parent_id,comment_id) AS root, MAX(id) AS latest, COUNT(*) AS total
                    FROM project_comments WHERE project_id=? GROUP BY COALESCE(parent_id,comment_id)
                )
                SELECT c.comment_id,c.plan_id,c.version_id,c.paragraph,c.resolved_by,
                       p.title AS plan_title,a.asset_id,a.name AS filename,v.revision,
                       t.total,m.author,m.created_at,substr(COALESCE(NULLIF(m.body,''),m.excerpt),1,160) AS preview,m.filename AS attachment
                FROM threads t JOIN project_comments c ON c.comment_id=t.root
                JOIN project_comments m ON m.id=t.latest
                LEFT JOIN project_plans p ON p.plan_id=c.plan_id AND p.project_id=c.project_id
                LEFT JOIN library_versions v ON v.version_id=c.version_id
                LEFT JOIN project_assets a ON a.asset_id=v.asset_id AND a.project_id=c.project_id
                WHERE c.project_id=? AND (c.plan_id IS NULL OR p.plan_id IS NOT NULL)
                AND (c.version_id IS NULL OR a.asset_id IS NOT NULL)
                ORDER BY t.latest DESC""",
                (pid, pid),
            ).fetchall()
        return [dict(row) for row in rows]

    def config_event(self, pid: str, actor: int, fields: str) -> None:
        with self._db.transaction() as conn:
            project_event(conn, pid, actor, "config", "configure", pid, fields)

    _event_source = (
        """
      FROM project_events e JOIN users u ON u.id=?
      LEFT JOIN project_event_inbox i ON i.event_id=e.event_id AND i.user_id=u.id
      WHERE e.project_id=? AND (e.managers_only=0 OR ?=1) AND """
        + VISIBLE_EVENT
    )
    _unread = " AND i.user_id IS NOT NULL AND i.read_at IS NULL"

    def events(
        self, pid: str, uid: int, manager: bool, view: str, category: str, limit: int, offset: int
    ) -> tuple[list[dict[str, Any]], int, int]:
        args: tuple[Any, ...] = (uid, pid, int(manager))
        source = self._event_source
        with self._db.connect() as conn:
            unread = conn.execute("SELECT COUNT(*) AS n" + source + self._unread, args).fetchone()[
                "n"
            ]
            if view == "unread":
                source += self._unread
            if view == "mine":
                source += " AND i.direct=1"
            if category:
                source += " AND e.category=?"
                args += (category,)
            total = conn.execute("SELECT COUNT(*) AS n" + source, args).fetchone()["n"]
            rows = conn.execute(
                """SELECT e.event_id,e.actor,e.category,e.action,e.target,e.label,e.created_at,
                i.direct,i.user_id IS NOT NULL AND i.read_at IS NULL AS unread,
                (SELECT c.comment_id FROM project_comments c WHERE c.comment_id=e.root_comment) AS comment_id,
                (SELECT c.plan_id FROM project_comments c WHERE c.comment_id=e.root_comment) AS plan_id,
                (SELECT c.version_id FROM project_comments c WHERE c.comment_id=e.root_comment) AS version_id,
                (SELECT a.name FROM project_assets a WHERE a.project_id=e.project_id AND a.asset_id=e.target) AS filename,
                (SELECT l.kind FROM project_asset_locations l WHERE l.asset_id=e.target) AS asset_kind,
                (SELECT p.title FROM project_plans p WHERE p.project_id=e.project_id AND p.plan_id=e.target) AS plan_title
                """
                + source
                + " ORDER BY e.id DESC LIMIT ? OFFSET ?",
                (*args, limit, offset),
            ).fetchall()
        return [dict(row) for row in rows], total, unread

    def read_events(self, pid: str, uid: int, manager: bool, eid: str | None) -> int:
        args: tuple[Any, ...] = (uid, pid, int(manager))
        source = self._event_source + self._unread
        if eid:
            source += " AND e.event_id=?"
            args += (eid,)
        with self._db.transaction() as conn:
            return int(
                conn.execute(
                    "UPDATE project_event_inbox SET read_at=? WHERE user_id=? AND event_id IN (SELECT e.event_id"
                    + source
                    + ")",
                    (now_ts(), uid, *args),
                ).rowcount
            )
