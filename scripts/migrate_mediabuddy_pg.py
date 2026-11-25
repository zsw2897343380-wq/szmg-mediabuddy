"""One-off legacy MediaBuddy -> main conversion on an OFFLINE restored PG copy.

Default mode is read-only. Never call this from application startup. Credentials
are accepted interactively, through stdin, or PGPASSWORD; never as CLI arguments.
See docs/mediabuddy-legacy-upgrade.md before using --apply.
"""

from __future__ import annotations

import argparse
import getpass
import hashlib
import io
import json
import os
import stat
import sys
import zipfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any

import psycopg
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row

DISCARDED_PACKAGE = "YHV9HW"
DISCARDED_NAME = "标题备选"
MAX_ARCHIVE_BYTES = 256 * 1024 * 1024


@dataclass
class Snapshot:
    owner: str
    files: dict[str, bytes]
    directories: list[str]


def unpack_archive(owner: str, payload: bytes, digest: str) -> Snapshot:
    if hashlib.sha256(payload).hexdigest() != digest:
        raise ValueError(f"Archive checksum mismatch: {owner}")
    files: dict[str, bytes] = {}
    directories: list[str] = []
    seen: set[str] = set()
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        entries = archive.infolist()
        if sum(entry.file_size for entry in entries) > MAX_ARCHIVE_BYTES:
            raise ValueError(f"Archive exceeds expanded-size limit: {owner}")
        for entry in entries:
            name = entry.orig_filename
            path = PurePosixPath(name)
            if (
                not name
                or path.is_absolute()
                or ".." in path.parts
                or "\\" in name
                or ":" in name
                or "\x00" in name
                or stat.S_ISLNK(entry.external_attr >> 16)
                or path.as_posix() == "."
            ):
                raise ValueError(f"Unsafe archive path: {owner}")
            relative = path.as_posix()
            if relative in seen:
                raise ValueError(f"Duplicate archive path: {owner}")
            seen.add(relative)
            if relative == ".snapshot-sha256":
                continue
            if entry.is_dir():
                directories.append(relative)
            else:
                files[relative] = archive.read(entry)  # Also verifies ZIP CRC.
        if any(
            parent.as_posix() in files for name in seen for parent in PurePosixPath(name).parents
        ):
            raise ValueError(f"Archive file/directory collision: {owner}")
    return Snapshot(owner, files, directories)


def read_plan(
    conn: Any, *, discard_missing_title: bool
) -> tuple[dict[str, Any], list[Snapshot], list[Snapshot]]:
    version = conn.execute("SELECT version FROM public._schema_version").fetchall()
    if len(version) != 1 or version[0]["version"] not in (23, 25):
        raise ValueError("Only legacy schema 23 or a resumable converted schema 25 is supported")
    report: dict[str, Any] = {"schema_version": version[0]["version"], "discarded_packages": []}
    collections: list[list[Snapshot]] = []
    for metadata, snapshots, key in (
        ("published_experts", "published_expert_snapshots", "published_expert_id"),
        ("skill_packages", "skill_package_snapshots", "skill_package_id"),
    ):
        rows = conn.execute(
            psycopg.sql.SQL(
                "SELECT p.{key} AS owner, p.name, s.archive, s.sha256 "
                "FROM public.{metadata} p LEFT JOIN public.{snapshots} s USING ({key}) ORDER BY p.{key}"
            ).format(
                key=psycopg.sql.Identifier(key),
                metadata=psycopg.sql.Identifier(metadata),
                snapshots=psycopg.sql.Identifier(snapshots),
            )
        ).fetchall()
        items = []
        for row in rows:
            owner = row["owner"]
            if any(char in owner for char in ("/", "\\", ":", "\x00")) or owner in ("", ".", ".."):
                raise ValueError("Unsafe resource identifier")
            if (
                metadata == "skill_packages"
                and owner == DISCARDED_PACKAGE
                and discard_missing_title
            ):
                if row["name"] != DISCARDED_NAME or row["archive"] is not None:
                    raise ValueError("Discard target changed; inspect it before proceeding")
                report["discarded_packages"].append(owner)
                continue
            if row["archive"] is None:
                raise ValueError(f"Missing snapshot: {metadata}/{owner}")
            item = unpack_archive(owner, bytes(row["archive"]), row["sha256"])
            if metadata == "published_experts" and "manifest.json" not in item.files:
                raise ValueError(f"Missing expert manifest: {owner}")
            items.append(item)
        orphans = conn.execute(
            psycopg.sql.SQL(
                "SELECT count(*) AS n FROM public.{snapshots} s LEFT JOIN public.{metadata} p USING ({key}) WHERE p.{key} IS NULL"
            ).format(
                key=psycopg.sql.Identifier(key),
                metadata=psycopg.sql.Identifier(metadata),
                snapshots=psycopg.sql.Identifier(snapshots),
            )
        ).fetchone()["n"]
        if orphans:
            raise ValueError(f"Orphan snapshots in {snapshots}")
        report[metadata] = {
            "resources": len(items),
            "files": sum(len(item.files) for item in items),
        }
        collections.append(items)
    return report, collections[0], collections[1]


def ensure_subset(existing: dict[str, bytes], expected: dict[str, bytes], owner: str) -> None:
    """Resume partial copies, but never overwrite changed or unrelated target files."""
    if any(path not in expected or expected[path] != content for path, content in existing.items()):
        raise ValueError(f"Target already contains differing files: {owner}")


def guard_target(database: str, confirmation: str | None, offline: bool) -> None:
    if not database.startswith("mediabuddy_main_") or database != confirmation or not offline:
        raise ValueError(
            "Apply requires an offline restored database named mediabuddy_main_*, "
            "--confirm-target-database with its exact name, and --offline-backup-confirmed"
        )


def remove_discarded_references(pool: Any) -> None:
    """Remove only the user-approved missing package from the offline target."""
    with pool.transaction() as conn:
        row = conn.execute(
            "SELECT name FROM skill_packages WHERE skill_package_id = ?", (DISCARDED_PACKAGE,)
        ).fetchone()
        if row is None:
            return
        if row["name"] != DISCARDED_NAME:
            raise ValueError("Discard target no longer matches the approved package")
        for agent in conn.execute(
            "SELECT agent_id, config_json, skill_package_ids FROM agents"
        ).fetchall():
            config = json.loads(agent["config_json"]) if agent["config_json"] else {}
            ids = config.get("skill_package_ids") if isinstance(config, dict) else None
            if isinstance(ids, list) and DISCARDED_PACKAGE in ids:
                config["skill_package_ids"] = [item for item in ids if item != DISCARDED_PACKAGE]
                conn.execute(
                    "UPDATE agents SET config_json = ? WHERE agent_id = ?",
                    (json.dumps(config, ensure_ascii=False), agent["agent_id"]),
                )
            mounted = json.loads(agent["skill_package_ids"]) if agent["skill_package_ids"] else []
            if isinstance(mounted, list) and DISCARDED_PACKAGE in mounted:
                conn.execute(
                    "UPDATE agents SET skill_package_ids = ? WHERE agent_id = ?",
                    (
                        json.dumps([item for item in mounted if item != DISCARDED_PACKAGE]),
                        agent["agent_id"],
                    ),
                )
        for setting in conn.execute(
            "SELECT key, value FROM settings WHERE key LIKE 'user_skill_library:%'"
        ).fetchall():
            data = json.loads(setting["value"])
            if not isinstance(data, dict):
                raise ValueError("Unexpected legacy user skill library format")
            for key in ("installed_package_ids", "disabled_package_ids"):
                if isinstance(data.get(key), list):
                    data[key] = [item for item in data[key] if item != DISCARDED_PACKAGE]
            if isinstance(data.get("skill_states"), dict):
                data["skill_states"].pop(DISCARDED_PACKAGE, None)
            conn.execute(
                "UPDATE settings SET value = ? WHERE key = ?",
                (json.dumps(data, ensure_ascii=False), setting["key"]),
            )
        conn.execute("DELETE FROM skill_packages WHERE skill_package_id = ?", (DISCARDED_PACKAGE,))


def apply_plan(dsn: str, experts: list[Snapshot], skills: list[Snapshot], *, discard: bool) -> None:
    # Use main's own schema reconciliation and storage libraries, never old runtime code.
    from octop_harness.backends.cloud_storage_base import CloudStorageBackend
    from octop_harness.backends.postgres import PostgresBackend, PostgresConfig

    from octop.infra.db import migrate
    from octop.infra.db.file_store import SKILL_PACKAGE_FILES
    from octop.infra.db.pool import PostgresPool
    from octop.infra.db.repos.control_files import ControlFileRepo

    pool = PostgresPool(dsn, min_size=1, max_size=2)
    backend = PostgresBackend(
        PostgresConfig.from_kwargs(
            connection_string=dsn, schema="public", table=SKILL_PACKAGE_FILES
        )
    )
    try:
        # Repair the two colliding migrations without lowering _schema_version.
        with pool.transaction() as conn:
            for filename in ("022_skill_package_shared.pg.sql", "023_user_groups.pg.sql"):
                source = Path(migrate.__file__).parent / "migrations" / filename
                for statement in migrate._split_pg_sql(source.read_text(encoding="utf-8")):
                    if not statement.upper().startswith("UPDATE _SCHEMA_VERSION"):
                        conn.execute(statement)
        migrate.run_migrations(pool)
        repo = ControlFileRepo(pool)
        for item in experts:
            existing = dict(repo.list_files(repo.PUBLISHED_EXPERT, item.owner))
            ensure_subset(existing, item.files, item.owner)
            repo.replace_tree(repo.PUBLISHED_EXPERT, item.owner, list(item.files.items()))
            if dict(repo.list_files(repo.PUBLISHED_EXPERT, item.owner)) != item.files:
                raise ValueError(f"Expert verification failed: {item.owner}")
        for item in skills:
            prefix = f"/{item.owner}/skills/"
            existing = {
                path.removeprefix(prefix): CloudStorageBackend._file_data_to_bytes(data)
                for path, data in backend._collect_recursive(prefix).items()
            }
            ensure_subset(existing, item.files, item.owner)
            for directory in item.directories:
                backend.mkdir_path(prefix + directory)
            uploaded = backend.upload_files(
                [(prefix + name, data) for name, data in item.files.items()]
            )
            if any(result.error for result in uploaded):
                raise ValueError(f"Skill upload failed: {item.owner}")
            downloaded = backend.download_files([prefix + name for name in item.files])
            actual = {
                result.path.removeprefix(prefix): result.content
                for result in downloaded
                if not result.error
            }
            if actual != item.files:
                raise ValueError(f"Skill verification failed: {item.owner}")
        if discard:
            remove_discarded_references(pool)
        with pool.transaction() as conn:
            conn.execute(
                "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                ("mediabuddy.legacy_pg_conversion", "main-schema25-files-v1"),
            )
    finally:
        backend.close()
        pool.close()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", required=True)
    parser.add_argument("--port", type=int, default=5432)
    parser.add_argument("--database", required=True)
    parser.add_argument("--user", required=True)
    parser.add_argument(
        "--sslmode", choices=("require", "verify-full", "prefer", "disable"), default="require"
    )
    parser.add_argument("--password-stdin", action="store_true")
    parser.add_argument(
        "--discard-missing-title",
        action="store_true",
        help="Discard only YHV9HW, after verifying its name and missing archive",
    )
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--confirm-target-database")
    parser.add_argument("--offline-backup-confirmed", action="store_true")
    args = parser.parse_args()
    password = (
        sys.stdin.readline().rstrip("\r\n") if args.password_stdin else os.environ.get("PGPASSWORD")
    )
    if password is None:
        password = getpass.getpass("Database password (not saved): ")
    dsn = make_conninfo(
        host=args.host,
        port=args.port,
        dbname=args.database,
        user=args.user,
        password=password,
        sslmode=args.sslmode,
        connect_timeout=10,
        application_name="mediabuddy_offline_conversion",
    )
    try:
        if args.apply:
            guard_target(args.database, args.confirm_target_database, args.offline_backup_confirmed)
        # Hold a session-level lock throughout the complete multi-connection conversion.
        with psycopg.connect(dsn, row_factory=dict_row, autocommit=True) as conn:
            conn.execute("SET statement_timeout = '60s'")
            conn.execute("SET lock_timeout = '5s'")
            if args.apply:
                if not conn.execute("SELECT pg_try_advisory_lock(734912806) AS locked").fetchone()[
                    "locked"
                ]:
                    raise ValueError("Another conversion is running")
                other_sessions = conn.execute(
                    "SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'"
                ).fetchone()["n"]
                if other_sessions:
                    raise ValueError("Target must be offline: other client sessions are connected")
            with conn.transaction():
                conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
                report, experts, skills = read_plan(
                    conn, discard_missing_title=args.discard_missing_title
                )
            if args.apply:
                apply_plan(dsn, experts, skills, discard=args.discard_missing_title)
                report["schema_version"] = 25
            report["mode"] = "applied-and-byte-verified" if args.apply else "read-only-audit"
            report["database"] = args.database
            print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0
    except Exception as exc:
        # Never print DSNs, credentials, query parameters, prompts or archive content.
        message = str(exc).replace(password, "[REDACTED]") if password else str(exc)
        if not isinstance(exc, (ValueError, zipfile.BadZipFile)):
            message = (
                "Database/storage operation failed; inspect the offline target before retrying"
            )
        print(f"STOP: {type(exc).__name__}: {message}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
