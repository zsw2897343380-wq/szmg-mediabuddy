"""One-time, non-destructive adoption of the previous recommendation catalog."""

from __future__ import annotations

import logging

from octop.infra.db.services import SharedServices
from octop.infra.skills.skill_package_store import SkillPackageStore
from octop.infra.skills.skill_packages import normalize_skill_files
from octop.infra.users.groups import RESOURCE_SKILL_PACKAGE, GroupAccess

logger = logging.getLogger(__name__)
_KEY = "shared_skills.adopted_packages.v1"


def adopt_recommended_skills(services: SharedServices) -> None:
    """Copy globally shared snapshot skills once; leave all packages intact."""
    if services.settings_repo.get(_KEY):
        return
    store = SkillPackageStore(
        repo=services.skill_package_repo,
        root=services.paths.skill_packages_dir,
        database=services.config.database,
    )
    access = GroupAccess(services.repos)
    failed = False
    for package in services.skill_package_repo.list_all():
        if not package.shared or package.copy_policy != "snapshot":
            continue
        if (
            access.visibility(RESOURCE_SKILL_PACKAGE, package.id, shared=True)["visibility"]
            != "all"
        ):
            continue
        try:
            for skill in store.list_skill_summaries(package.id):
                slug = str(skill["slug"])
                files = list(normalize_skill_files(store.read_skill_files(package.id, slug)))
                services.shared_skill_repo.publish(
                    slug, package.created_by, files, category=package.name
                )
        except Exception:
            failed = True
            logger.exception("Could not adopt recommended skills from %s", package.id)
    if not failed:
        services.settings_repo.set(_KEY, "1")
