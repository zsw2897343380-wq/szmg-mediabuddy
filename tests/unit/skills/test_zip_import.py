"""Archive validation, indexing without resource reads, and install-time expansion."""

import io
import stat
import zipfile

import pytest

from octop.infra.errors import OctopError
from octop.infra.skills import zip_import


def archive_bytes(files):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, content in files:
            info = zipfile.ZipInfo(path) if isinstance(path, str) else path
            # ZipInfo normalizes backslashes on Windows; construct the raw ZIP name.
            if isinstance(path, str):
                info.filename = path
            archive.writestr(info, content, compress_type=zipfile.ZIP_DEFLATED)
    return buffer.getvalue()


@pytest.mark.parametrize("prefix", ["", "news/", "wrapper/news/"])
def test_index_reads_only_manifest_and_install_preserves_tree(prefix, monkeypatch):
    files = [("SKILL.md", b"# News"), ("scripts/data.bin", b"\x00\xff"), ("empty/", b"")]
    data = archive_bytes([(prefix + path, content) for path, content in files])
    opened = []
    original = zipfile.ZipFile.open

    def observe(self, member, *args, **kwargs):
        opened.append(member.filename)
        return original(self, member, *args, **kwargs)

    monkeypatch.setattr(zipfile.ZipFile, "open", observe)
    parts = zip_import.inspect_skill_zip(data, "news.zip")
    assert [(s.slug, s.root, s.manifest) for s in parts] == [("news", prefix, "# News")]
    assert opened == [prefix + "SKILL.md"]
    assert dict(zip_import.extract_skill_zip(data, "news.zip", prefix)) == dict(files)


def test_root_skill_does_not_install_other_indexed_skills():
    data = archive_bytes([("SKILL.md", b"# Root"), ("other/SKILL.md", b"# Other")])
    assert dict(zip_import.extract_skill_zip(data, "root.zip", "")) == {"SKILL.md": b"# Root"}


@pytest.mark.parametrize(
    "path", ["../escape", "/absolute", "C:/escape", "demo/../../escape", "demo\\escape"]
)
def test_unsafe_paths_rejected_before_publication(path):
    data = archive_bytes([("demo/SKILL.md", b"# Demo"), (path, b"bad")])
    with pytest.raises(OctopError):
        zip_import.inspect_skill_zip(data, "demo.zip")


@pytest.mark.parametrize(
    "files",
    [
        [("readme.md", b"no skill")],
        [("SKILL.md", b"\xff")],
        [("SKILL.md", b"# Demo"), ("./SKILL.md", b"duplicate")],
    ],
)
def test_invalid_manifests_and_normalized_duplicates_rejected(files):
    with pytest.raises(OctopError):
        zip_import.inspect_skill_zip(archive_bytes(files), "demo.zip")


def test_symlink_and_damaged_zip_rejected():
    info = zipfile.ZipInfo("demo/link")
    info.create_system = 3
    info.external_attr = (stat.S_IFLNK | 0o777) << 16
    data = archive_bytes([("demo/SKILL.md", b"# Demo"), (info, b"/outside")])
    for invalid in (data, b"not a ZIP"):
        with pytest.raises(OctopError):
            zip_import.inspect_skill_zip(invalid, "demo.zip")


def test_expansion_and_member_limits_checked_without_reading_assets(monkeypatch):
    data = archive_bytes([("SKILL.md", b"# Demo"), ("large.txt", b"x" * 5000)])
    monkeypatch.setattr(zip_import, "MAX_SKILL_BYTES", 1000)
    with pytest.raises(OctopError):
        zip_import.inspect_skill_zip(data, "demo.zip")
    monkeypatch.setattr(zip_import, "MAX_SKILL_BYTES", 10000)
    monkeypatch.setattr(zip_import, "MAX_SKILL_FILES", 1)
    with pytest.raises(OctopError):
        zip_import.inspect_skill_zip(data, "demo.zip")
