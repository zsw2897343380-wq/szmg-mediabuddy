"""Upgrade existing shared file trees without modifying their contents."""

from octop.infra.db import migrate
from octop.infra.db.pool import SqlitePool
from octop.infra.db.repos.shared_skills import SharedSkillRepo


def test_v33_archive_migration_preserves_legacy_skills_and_restarts(tmp_path, monkeypatch):
    pool = SqlitePool(tmp_path / "legacy.db")
    discover = migrate._discover
    with monkeypatch.context() as scoped:
        scoped.setattr(
            migrate, "_discover", lambda dialect: [(v, p) for v, p in discover(dialect) if v <= 33]
        )
        migrate.run_migrations(pool)
    with pool.transaction() as conn:
        conn.execute(
            "INSERT INTO shared_skills(skill_id, slug, created_by, manifest, created_at, updated_at) "
            "VALUES ('old-id', 'legacy', '1', '# Legacy', 1, 1)"
        )
        conn.execute(
            "INSERT INTO shared_skill_files(skill_id, path, content) VALUES (?, ?, ?)",
            ("old-id", "SKILL.md", b"# Legacy"),
        )
    migrate.run_migrations(pool)
    migrate.run_migrations(pool)
    row = SharedSkillRepo(pool).get("legacy")
    assert row["skill_id"] == "old-id"
    assert row["archive_file_id"] is None
    assert row["archive_root"] == ""
    assert SharedSkillRepo(pool).files("legacy") == [("SKILL.md", b"# Legacy")]
    with pool.connect() as conn:
        assert conn.execute("SELECT version FROM _schema_version").fetchone()[0] == 36
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    pool.close()
