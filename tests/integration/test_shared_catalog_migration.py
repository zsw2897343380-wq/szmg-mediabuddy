"""Upgrade preserves the old public catalog without exposing restricted packages."""

from __future__ import annotations

from typing import Any

from octop.infra.skills.shared_catalog_migration import adopt_recommended_skills
from octop.infra.skills.skill_package_store import SkillPackageStore
from octop.infra.users.groups import RESOURCE_SKILL_PACKAGE, GroupAccess


async def test_adopts_public_snapshots_once_and_preserves_package(env: Any) -> None:
    _, server, _ = env
    services = server.services
    services.settings_repo.delete("shared_skills.adopted_packages.v1")
    store = SkillPackageStore(
        repo=services.skill_package_repo,
        root=server.paths.skill_packages_dir,
        database=services.config.database,
    )
    files = [("SKILL.md", b"# Original"), ("scripts/file.bin", b"\x00\xff")]
    for name, shared, policy in [
        ("News", True, "snapshot"),
        ("Private", False, "snapshot"),
        ("Locked", True, "lock"),
    ]:
        row = store.create(
            name=name, description="", created_by="1", shared=shared, copy_policy=policy
        )
        store.write_skill(row.id, name.lower(), files)
    adopt_recommended_skills(services)
    rows = services.shared_skill_repo.list_all()
    assert [(row["slug"], row["category"]) for row in rows] == [("news", "News")]
    assert len(services.skill_package_repo.list_all()) == 3
    assert dict(services.shared_skill_repo.files("news")) == dict(files)
    # A later publication must not be overwritten by another server startup.
    services.shared_skill_repo.publish(
        "news", "1", [("SKILL.md", b"# New")], overwrite=True, category="Finance"
    )
    adopt_recommended_skills(services)
    assert services.shared_skill_repo.get("news")["category"] == "Finance"
    assert services.shared_skill_repo.files("news") == [("SKILL.md", b"# New")]


async def test_skips_group_restricted_packages(env: Any) -> None:
    _, server, _ = env
    services = server.services
    services.settings_repo.delete("shared_skills.adopted_packages.v1")
    store = SkillPackageStore(
        repo=services.skill_package_repo,
        root=server.paths.skill_packages_dir,
        database=services.config.database,
    )
    row = store.create(name="Group", description="", created_by="1", shared=True)
    store.write_skill(row.id, "restricted", [("SKILL.md", b"# Group only")])
    from unittest.mock import patch

    with patch.object(
        GroupAccess, "visibility", return_value={"visibility": "groups", "group_ids": ["team"]}
    ) as visibility:
        adopt_recommended_skills(services)
        visibility.assert_called_with(RESOURCE_SKILL_PACKAGE, row.id, shared=True)
    assert services.shared_skill_repo.list_all() == []
