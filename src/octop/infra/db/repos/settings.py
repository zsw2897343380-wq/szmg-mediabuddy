"""Settings KV store — lightweight key/value pairs backed by SQLite."""

from __future__ import annotations

from octop.infra.db.pool import DatabasePool
from octop.infra.db.repos._base import now_ts
from octop.infra.db.repos.secrets import put_secret


class SettingsRepo:
    _KEY_ACTIVE_MODEL = "active_model"

    def __init__(self, db: DatabasePool):
        self._db = db

    def get(self, key: str) -> str | None:
        with self._db.connect() as conn:
            r = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
        return r["value"] if r else None

    def set(self, key: str, value: str) -> None:
        self.set_many({key: value})

    def set_many(
        self, values: dict[str, str], *, sealed_secrets: dict[str, bytes] | None = None
    ) -> None:
        with self._db.transaction() as conn:
            conn.executemany(
                "INSERT INTO settings(key, value) VALUES(?, ?)"
                " ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                list(values.items()),
            )
            if sealed_secrets:
                for key, value in sealed_secrets.items():
                    put_secret(conn, key, value)

    def delete(self, key: str) -> None:
        with self._db.transaction() as conn:
            conn.execute("DELETE FROM settings WHERE key = ?", (key,))

    def compare_and_set(
        self,
        key: str,
        expected: str | None,
        value: str,
        *,
        audit: tuple[str, str] | None = None,
        capsule_bindings: list[tuple[str, str, str]] | None = None,
    ) -> bool:
        """Atomically reject a stale configuration editor on SQLite and PostgreSQL."""
        with self._db.transaction() as conn:
            if expected is None:
                result = conn.execute(
                    "INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO NOTHING",
                    (key, value),
                )
            else:
                result = conn.execute(
                    "UPDATE settings SET value = ? WHERE key = ? AND value = ?",
                    (value, key, expected),
                )
            if result.rowcount != 1:
                return False
            if capsule_bindings is not None:
                lock = " FOR UPDATE" if self._db.dialect == "postgresql" else ""
                for wid in sorted({b[2] for b in capsule_bindings}):
                    if not conn.execute(
                        "SELECT whitelist_id FROM capsule_whitelists WHERE whitelist_id=?" + lock,
                        (wid,),
                    ).fetchone():
                        raise LookupError
                conn.execute("DELETE FROM capsule_whitelist_bindings")
                if capsule_bindings:
                    conn.executemany(
                        "INSERT INTO capsule_whitelist_bindings(stage,capsule_id,whitelist_id) VALUES(?,?,?)",
                        capsule_bindings,
                    )
            if audit:
                conn.execute(
                    "INSERT INTO audit_log(ts,actor,action,target) VALUES(?,?,?,?)",
                    (now_ts(), *audit, key),
                )
            return True

    def get_active_model(self) -> tuple[str, str]:
        """Return (provider_name, model_id); empty strings if not set."""
        raw = self.get(self._KEY_ACTIVE_MODEL) or ""
        name, _, model = raw.partition("/")
        return name, model

    def set_active_model(self, provider_name: str, model_id: str) -> None:
        self.set(self._KEY_ACTIVE_MODEL, f"{provider_name}/{model_id}")
