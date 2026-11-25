"""Safety checks for the one-off, offline MediaBuddy conversion tool."""

from __future__ import annotations

import hashlib
import importlib.util
import io
import stat
import sys
import zipfile
from pathlib import Path
from unittest.mock import Mock

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "migrate_mediabuddy_pg.py"
SPEC = importlib.util.spec_from_file_location("mediabuddy_pg_conversion", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
conversion = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = conversion
SPEC.loader.exec_module(conversion)


def archive(entries: list[tuple[str, bytes]]) -> bytes:
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as zipped:
        for name, payload in entries:
            zipped.writestr(name, payload)
    return output.getvalue()


def unpack(payload: bytes):
    return conversion.unpack_archive("EXPERT1", payload, hashlib.sha256(payload).hexdigest())


def test_archive_preserves_text_binary_empty_directory_and_excludes_cache_marker():
    result = unpack(
        archive(
            [
                ("SOUL.md", "中文提示词".encode()),
                ("assets/image.png", b"\x89PNG\x00\xff"),
                ("empty/", b""),
                (".snapshot-sha256", b"old cache marker"),
            ]
        )
    )
    assert result.files == {
        "SOUL.md": "中文提示词".encode(),
        "assets/image.png": b"\x89PNG\x00\xff",
    }
    assert result.directories == ["empty"]


@pytest.mark.parametrize("path", ["../escape", "/absolute", "C:/file", "a\\b", "a/../../b", "."])
def test_unsafe_archive_paths_are_rejected(path):
    payload = archive([(path, b"data")])
    if path == "a\\b":
        # ZipInfo normalizes the host separator on Windows when creating ZIPs.
        payload = payload.replace(b"a/b", b"a\\b")
    with pytest.raises(ValueError, match="Unsafe archive"):
        unpack(payload)


def test_checksum_mismatch_is_rejected():
    with pytest.raises(ValueError, match="checksum"):
        conversion.unpack_archive("EXPERT1", b"bad", "0" * 64)


def test_archive_collision_is_rejected():
    with pytest.raises(ValueError, match="collision"):
        unpack(archive([("folder", b"a"), ("folder/file", b"b")]))


def test_archive_symlink_is_rejected():
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as zipped:
        entry = zipfile.ZipInfo("link")
        entry.create_system = 3
        entry.external_attr = (stat.S_IFLNK | 0o777) << 16
        zipped.writestr(entry, "/outside")
    with pytest.raises(ValueError, match="Unsafe archive"):
        unpack(output.getvalue())


def test_archive_expansion_limit(monkeypatch):
    monkeypatch.setattr(conversion, "MAX_ARCHIVE_BYTES", 3)
    with pytest.raises(ValueError, match="size limit"):
        unpack(archive([("file", b"1234")]))


@pytest.mark.parametrize(
    "database,confirmation,offline",
    [
        ("mediabuddy", "mediabuddy", True),
        ("mediabuddy_main_rehearsal", "other", True),
        ("mediabuddy_main_rehearsal", "mediabuddy_main_rehearsal", False),
    ],
)
def test_apply_guard_refuses_original_db_or_missing_confirmation(database, confirmation, offline):
    with pytest.raises(ValueError, match="offline restored"):
        conversion.guard_target(database, confirmation, offline)


def test_apply_guard_accepts_confirmed_copy():
    conversion.guard_target("mediabuddy_main_rehearsal", "mediabuddy_main_rehearsal", True)


def test_partial_matching_target_is_resumable():
    conversion.ensure_subset({"a": b"a"}, {"a": b"a", "b": b"b"}, "id")


@pytest.mark.parametrize("existing", [{"a": b"changed"}, {"unexpected": b"extra"}])
def test_differing_target_is_not_overwritten(existing):
    with pytest.raises(ValueError, match="differing files"):
        conversion.ensure_subset(existing, {"a": b"a"}, "id")


def plan_connection(skill_rows):
    conn = Mock()
    results = [
        Mock(fetchall=lambda: [{"version": 23}]),
        Mock(fetchall=lambda: []),
        Mock(fetchone=lambda: {"n": 0}),
        Mock(fetchall=lambda: skill_rows),
        Mock(fetchone=lambda: {"n": 0}),
    ]
    conn.execute.side_effect = results
    return conn


def test_read_plan_discards_only_approved_missing_title():
    payload = archive([("kept/SKILL.md", b"keep")])
    rows = [
        {"owner": "YHV9HW", "name": conversion.DISCARDED_NAME, "archive": None, "sha256": None},
        {
            "owner": "YJE6BA",
            "name": "mediabuddy-headline-options",
            "archive": payload,
            "sha256": hashlib.sha256(payload).hexdigest(),
        },
    ]
    report, _, skills = conversion.read_plan(plan_connection(rows), discard_missing_title=True)
    assert report["discarded_packages"] == ["YHV9HW"]
    assert [item.owner for item in skills] == ["YJE6BA"]


@pytest.mark.parametrize(
    "name,payload", [("renamed", None), (conversion.DISCARDED_NAME, b"now exists")]
)
def test_read_plan_refuses_changed_discard_target(name, payload):
    rows = [{"owner": "YHV9HW", "name": name, "archive": payload, "sha256": None}]
    with pytest.raises(ValueError, match="Discard target changed"):
        conversion.read_plan(plan_connection(rows), discard_missing_title=True)


@pytest.mark.parametrize("owner,discard", [("YHV9HW", False), ("another-package", True)])
def test_read_plan_refuses_unapproved_missing_archive(owner, discard):
    rows = [{"owner": owner, "name": conversion.DISCARDED_NAME, "archive": None, "sha256": None}]
    with pytest.raises(ValueError, match="Missing snapshot"):
        conversion.read_plan(plan_connection(rows), discard_missing_title=discard)
