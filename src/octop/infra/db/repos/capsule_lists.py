"""Storage for reusable First Scene capsule lists."""

from __future__ import annotations

from typing import Any

from octop.infra.db.pool import DatabasePool
from octop.infra.db.repos._base import now_ts
from octop.infra.utils.ulid import new_ulid


class CapsuleListRepo:
    def __init__(self, db: DatabasePool):
        self._db = db

    @staticmethod
    def _audit(conn: Any, actor: str, action: str, wid: str, target: str = "") -> None:
        conn.execute(
            "INSERT INTO audit_log(ts,actor,action,target,payload) VALUES(?,?,?,?,?)",
            (now_ts(), actor, "capsule_list." + action, wid, target or None),
        )

    def lists(self) -> list[dict[str, Any]]:
        with self._db.connect() as conn:
            return [
                dict(row)
                for row in conn.execute("""SELECT w.whitelist_id,w.name,w.revision,w.enabled,
                (SELECT COUNT(*) FROM capsule_whitelist_members m WHERE m.whitelist_id=w.whitelist_id) AS total
                FROM capsule_whitelists w ORDER BY w.id DESC""").fetchall()
            ]

    def get(self, wid: str) -> dict[str, Any] | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT name,enabled,revision FROM capsule_whitelists WHERE whitelist_id=?", (wid,)
            ).fetchone()
            return dict(row) if row else None

    def create(self, name: str, actor: str) -> str:
        wid = new_ulid()
        with self._db.transaction() as conn:
            if not conn.execute(
                "INSERT INTO capsule_whitelists(whitelist_id,name) VALUES(?,?) ON CONFLICT(name) DO NOTHING RETURNING id",
                (wid, name),
            ).fetchone():
                raise ValueError
            self._audit(conn, actor, "create", wid)
        return wid

    @staticmethod
    def _advance(conn: Any, wid: str, revision: int) -> None:
        if not conn.execute(
            "UPDATE capsule_whitelists SET revision=revision+1 WHERE whitelist_id=? AND revision=? RETURNING id",
            (wid, revision),
        ).fetchone():
            raise ValueError

    def change(self, wid: str, revision: int, actor: str, name: str | None, enabled: bool) -> None:
        with self._db.transaction() as conn:
            self._advance(conn, wid, revision)
            if name is None:
                if conn.execute(
                    "SELECT 1 FROM capsule_whitelist_bindings WHERE whitelist_id=?", (wid,)
                ).fetchone():
                    raise ValueError
                conn.execute("DELETE FROM capsule_whitelists WHERE whitelist_id=?", (wid,))
                action = "delete"
            else:
                if conn.execute(
                    "SELECT 1 FROM capsule_whitelists WHERE name=? AND whitelist_id<>?", (name, wid)
                ).fetchone():
                    raise ValueError
                conn.execute(
                    "UPDATE capsule_whitelists SET name=?,enabled=? WHERE whitelist_id=?",
                    (name, int(enabled), wid),
                )
                action = "enable_or_edit" if enabled else "disable"
            self._audit(conn, actor, action, wid)

    def page(
        self, wid: str, query: str, offset: int, limit: int
    ) -> tuple[list[dict[str, Any]], int]:
        where = "whitelist_id=?"
        params: list[Any] = [wid]
        if query:
            where += " AND (mobile LIKE ? OR name LIKE ? OR department LIKE ?)"
            params.extend(["%" + query + "%"] * 3)
        with self._db.connect() as conn:
            total = conn.execute(
                "SELECT count(*) AS n FROM capsule_whitelist_members WHERE " + where, params
            ).fetchone()["n"]
            rows = conn.execute(
                "SELECT member_id,mobile,name,department,remark FROM capsule_whitelist_members WHERE "
                + where
                + " ORDER BY mobile LIMIT ? OFFSET ?",
                (*params, limit, offset),
            ).fetchall()
        return [dict(row) for row in rows], total

    def member(
        self,
        wid: str,
        revision: int,
        actor: str,
        mid: str | None,
        fields: tuple[str, str, str, str] | None,
    ) -> None:
        with self._db.transaction() as conn:
            self._advance(conn, wid, revision)
            if not fields:
                result = conn.execute(
                    "DELETE FROM capsule_whitelist_members WHERE whitelist_id=? AND member_id=?",
                    (wid, mid),
                )
                action = "remove"
            elif mid:
                mobile, name, dept, note = fields
                if (
                    mobile
                    and conn.execute(
                        "SELECT 1 FROM capsule_whitelist_members WHERE whitelist_id=? AND mobile=? AND member_id<>?",
                        (wid, mobile, mid),
                    ).fetchone()
                ):
                    raise ValueError
                result = conn.execute(
                    "UPDATE capsule_whitelist_members SET mobile=COALESCE(NULLIF(?,''),mobile),name=?,department=?,remark=? WHERE whitelist_id=? AND member_id=?",
                    (mobile, name, dept, note, wid, mid),
                )
                action = "edit"
            else:
                mid = new_ulid()
                result = conn.execute(
                    "INSERT INTO capsule_whitelist_members(member_id,whitelist_id,mobile,name,department,remark) VALUES(?,?,?,?,?,?) ON CONFLICT(whitelist_id,mobile) DO NOTHING",
                    (mid, wid, *fields),
                )
                action = "add"
            if not result.rowcount:
                raise ValueError
            self._audit(conn, actor, action, wid, mid or "")

    def start(self, wid: str, uid: int, actor: str, operation: str) -> str:
        jid = new_ulid()
        ts = now_ts()
        with self._db.transaction() as conn:
            self._expire(conn, ts)
            if not conn.execute(
                """INSERT INTO capsule_whitelist_imports(import_id,whitelist_id,user_id,operation,status,revision,created_at,updated_at)
            SELECT ?,whitelist_id,?,?,'reading',revision,?,? FROM capsule_whitelists WHERE whitelist_id=? RETURNING id""",
                (jid, uid, operation, ts, ts, wid),
            ).fetchone():
                raise ValueError
            self._audit(conn, actor, "upload." + operation, wid, jid)
        return jid

    @staticmethod
    def _expire(conn: Any, ts: int) -> None:
        conn.execute(
            """UPDATE capsule_whitelist_imports SET status='expired',staged=NULL WHERE
           (status='preview' AND updated_at<?) OR (status IN ('reading','applying') AND updated_at<?)""",
            (ts - 86400, ts - 1800),
        )

    def jobs(self, wid: str, uid: int, jid: str = "") -> list[dict[str, Any]]:
        with self._db.transaction() as conn:
            self._expire(conn, now_ts())
            rows = conn.execute(
                """SELECT import_id,operation,status,revision,progress,summary,created_at
            FROM capsule_whitelist_imports WHERE whitelist_id=? AND user_id=? AND (?='' OR import_id=?) ORDER BY id DESC LIMIT 30""",
                (wid, uid, jid, jid),
            ).fetchall()
            return [dict(r) for r in rows]

    def job_data(self, wid: str, uid: int, jid: str) -> dict[str, Any] | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT errors,staged FROM capsule_whitelist_imports WHERE whitelist_id=? AND user_id=? AND import_id=?",
                (wid, uid, jid),
            ).fetchone()
            return dict(row) if row else None

    def numbers(self, wid: str) -> set[str]:
        with self._db.connect() as conn:
            return {
                row["mobile"]
                for row in conn.execute(
                    "SELECT mobile FROM capsule_whitelist_members WHERE whitelist_id=?", (wid,)
                ).fetchall()
            }

    def progress(self, jid: str, n: int) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "UPDATE capsule_whitelist_imports SET progress=?,updated_at=? WHERE import_id=? AND status='reading'",
                (n, now_ts(), jid),
            )

    def preview(self, jid: str, summary: str, issues: str, staged: str | None) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                """UPDATE capsule_whitelist_imports SET status=?,progress=100,summary=?,errors=?,staged=?,updated_at=?
             WHERE import_id=? AND status='reading'""",
                ("preview" if staged else "invalid", summary, issues, staged, now_ts(), jid),
            )

    def fail(self, jid: str, status: str) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                """UPDATE capsule_whitelist_imports SET status=?,staged=NULL,updated_at=?
                WHERE import_id=? AND status IN ('reading','applying')""",
                (status, now_ts(), jid),
            )

    def decide(self, wid: str, uid: int, jid: str, actor: str, confirm: bool) -> None:
        with self._db.transaction() as conn:
            self._expire(conn, now_ts())
            if not conn.execute(
                """UPDATE capsule_whitelist_imports SET status=?,staged=CASE WHEN ?=1 THEN staged ELSE NULL END,
                progress=0,updated_at=? WHERE whitelist_id=? AND user_id=? AND import_id=? AND status='preview'
                RETURNING id""",
                ("applying" if confirm else "cancelled", int(confirm), now_ts(), wid, uid, jid),
            ).fetchone():
                raise ValueError
            self._audit(conn, actor, "confirm" if confirm else "cancel", wid, jid)

    def apply_import(
        self,
        wid: str,
        jid: str,
        actor: str,
        revision: int,
        operation: str,
        rows: list[tuple[str, str, str, str]],
    ) -> None:
        with self._db.transaction() as conn:
            self._advance(conn, wid, revision)
            if not conn.execute(
                """UPDATE capsule_whitelist_imports SET status='done',progress=100,staged=NULL,updated_at=?
                WHERE import_id=? AND whitelist_id=? AND status='applying' RETURNING id""",
                (now_ts(), jid, wid),
            ).fetchone():
                raise ValueError
            if operation == "replace":
                conn.execute("DELETE FROM capsule_whitelist_members WHERE whitelist_id=?", (wid,))
            if operation == "remove":
                conn.executemany(
                    "DELETE FROM capsule_whitelist_members WHERE whitelist_id=? AND mobile=?",
                    ((wid, r[0]) for r in rows),
                )
            else:
                conn.executemany(
                    """INSERT INTO capsule_whitelist_members(member_id,whitelist_id,mobile,name,department,remark)
                 VALUES(?,?,?,?,?,?) ON CONFLICT(whitelist_id,mobile) DO NOTHING""",
                    ((new_ulid(), wid, *row) for row in rows),
                )
            self._audit(conn, actor, "import." + operation, wid, jid)

    def verify_mobile(self, uid: int, mobile: str) -> None:
        with self._db.transaction() as conn:
            conn.execute(
                "INSERT INTO dyxz_verified_mobiles(user_id,mobile) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET mobile=excluded.mobile",
                (uid, mobile),
            )

    def mobile_access(self, uid: int) -> tuple[str, set[str]]:
        with self._db.connect() as conn:
            rows = conn.execute(
                """SELECT v.mobile,w.whitelist_id FROM dyxz_verified_mobiles v
                LEFT JOIN capsule_whitelist_members m ON m.mobile=v.mobile
                LEFT JOIN capsule_whitelists w ON w.whitelist_id=m.whitelist_id AND w.enabled=1
                WHERE v.user_id=?""",
                (uid,),
            ).fetchall()
            return (
                rows[0]["mobile"] if rows else "",
                {r["whitelist_id"] for r in rows if r["whitelist_id"]},
            )
