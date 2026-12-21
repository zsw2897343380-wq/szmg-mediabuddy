"""Write the project timeline and recipient snapshot in the mutation transaction."""

from collections.abc import Collection
from typing import Any

from octop.infra.db.repos._base import now_ts, sql_in_placeholders
from octop.infra.utils.ulid import new_ulid

# Use the same visibility rule when delivering, listing and marking read.
# Mirrors ThreadRepo._with_recipients and thread_visible_to.
VISIBLE_EVENT = """(e.category NOT IN ('task','review') OR EXISTS (
    SELECT 1 FROM threads t WHERE t.thread_id=e.target AND t.agent_id=e.project_id
    AND (t.user_id=u.id OR t.contributed=1
      OR EXISTS(SELECT 1 FROM project_task_members m WHERE m.thread_id=t.thread_id AND m.user_id=u.id)
      OR EXISTS(SELECT 1 FROM project_task_roles r WHERE r.thread_id=t.thread_id AND r.user_id=u.id))))
"""


def project_event(
    conn: Any,
    pid: str,
    actor: int | str,
    category: str,
    action: str,
    target: str = "",
    label: str = "",
    *,
    direct: Collection[int] = (),
    root: str | None = None,
    managers: bool = False,
) -> None:
    if isinstance(actor, int):
        actor = conn.execute("SELECT username FROM users WHERE id=?", (actor,)).fetchone()[
            "username"
        ]
    eid = new_ulid()
    conn.execute(
        """INSERT INTO project_events(event_id,project_id,actor,category,action,target,label,root_comment,managers_only,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)""",
        (eid, pid, actor, category, action, target, label, root, int(managers), now_ts()),
    )
    # Snapshot current recipients. Future grants must not create old notifications.
    conn.execute(
        """INSERT INTO project_event_inbox(event_id,user_id)
        SELECT e.event_id,u.id FROM users u JOIN (
            SELECT user_id FROM agents WHERE agent_id=?
            UNION SELECT user_id FROM project_members WHERE project_id=? AND (?=0 OR role='admin')
        ) members ON u.id=members.user_id JOIN project_events e ON e.event_id=?
        WHERE u.username<>e.actor AND u.disabled=0 AND """
        + VISIBLE_EVENT,
        (pid, pid, int(managers), eid),
    )
    if direct:
        conn.execute(
            f"UPDATE project_event_inbox SET direct=1 WHERE event_id=? AND user_id IN ({sql_in_placeholders(len(direct))})",
            (eid, *direct),
        )
