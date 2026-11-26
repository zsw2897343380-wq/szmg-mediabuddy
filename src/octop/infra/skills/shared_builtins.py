"""Read shipped skill assets for publication into the control-plane catalog."""

from __future__ import annotations

from importlib import resources
from importlib.resources.abc import Traversable

from octop.infra.agents.builtin_skills import RETIRED_BUILTIN_SKILLS
from octop.infra.utils.locale import Locale


def _files(root: Traversable, prefix: str = "") -> dict[str, bytes]:
    result: dict[str, bytes] = {}
    for entry in root.iterdir():
        if entry.name.startswith((".", "__")):
            continue
        path = f"{prefix}{entry.name}"
        if entry.is_dir():
            nested = _files(entry, f"{path}/")
            result.update(nested or {f"{path}/": b""})
        else:
            result[path] = entry.read_bytes()
    return result


def packaged_builtin_skills(locale: Locale) -> dict[str, list[tuple[str, bytes]]]:
    """Merge packaged language assets, with Octop-owned skills taking precedence."""
    harness = resources.files("octop_harness.builtin.skills")
    roots = [harness.joinpath("en")]
    if locale != "en" and harness.joinpath(locale).is_dir():
        roots.append(harness.joinpath(locale))
    roots.append(resources.files("octop.infra.agents.builtin_skills"))
    skills: dict[str, dict[str, bytes]] = {}
    for root in roots:
        for entry in root.iterdir():
            if entry.name.startswith((".", "__")) or entry.name in RETIRED_BUILTIN_SKILLS:
                continue
            if entry.is_dir() and entry.joinpath("SKILL.md").is_file():
                skills.setdefault(entry.name, {}).update(_files(entry))
    return {slug: sorted(files.items()) for slug, files in sorted(skills.items())}
