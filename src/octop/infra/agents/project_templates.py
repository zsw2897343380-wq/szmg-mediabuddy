"""Project starter kits: localized instructions and real workspace examples."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING, Any

from pydantic import BaseModel

from octop.i18n import tr
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.utils.locale import normalize_locale

if TYPE_CHECKING:
    from octop.infra.agents.manager import AgentCreateSpec
    from octop.infra.db.repos.agents import AgentRow

TEMPLATE_IDS = ("getting-started", "product", "research", "knowledge", "delivery", "testing")
FILE_KEYS = {
    "project/README.md": "guide",
    "project/brief.md": "brief",
    "project/examples/sample.md": "example",
    "project/examples/tracker.csv": "tracker",
    "project/checklist.md": "checklist",
}
_MARKER = ".octop/project-template.json"


class ProjectTemplateFile(BaseModel):
    path: str
    content: str


class ProjectTemplate(BaseModel):
    id: str
    locale: str
    name: str
    description: str
    instructions: str
    starter: str
    files: list[ProjectTemplateFile]


def project_template(template_id: str, locale: str) -> ProjectTemplate:
    if template_id not in TEMPLATE_IDS:
        raise OctopError(ErrorCode.NOT_FOUND, "Unknown project template")
    loc = normalize_locale(locale)
    prefix = f"projectTemplates.{template_id}"
    return ProjectTemplate(
        id=template_id,
        locale=loc,
        name=tr(f"{prefix}.name", loc),
        description=tr(f"{prefix}.description", loc),
        instructions=tr(f"{prefix}.instructions", loc),
        starter=tr(f"{prefix}.starter", loc),
        files=[
            ProjectTemplateFile(path=path, content=tr(f"{prefix}.{key}", loc))
            for path, key in FILE_KEYS.items()
        ],
    )


def list_project_templates(locale: str) -> list[ProjectTemplate]:
    return [project_template(template_id, locale) for template_id in TEMPLATE_IDS]


async def seed_project_template(workspace: Any, template: ProjectTemplate) -> None:
    """Seed once, preserving existing files after retries and runtime restarts."""
    if await workspace.aread_text(_MARKER) is not None:
        return
    for file in template.files:
        if await workspace.aread_text(file.path) is None:
            await workspace.awrite_text(file.path, file.content, force=False)
    # Only mark completion after every file has been written successfully.
    await workspace.awrite_text(_MARKER, template.model_dump_json(exclude={"files"}))


def prepare_project_template(
    spec: AgentCreateSpec, template_id: str, locale: str
) -> Callable[[AgentRow, Any], Awaitable[None]]:
    if spec.kind != "project":
        raise OctopError(ErrorCode.CONFIG_CONFLICT, "Project templates require kind=project")
    template = project_template(template_id, locale)
    if spec.system_prompt is None:
        spec.system_prompt = template.instructions
    if spec.description is None:
        spec.description = template.description
    spec.config = {
        **spec.config,
        "project_template_id": template.id,
        "project_template_locale": template.locale,
    }

    async def initialize(row: AgentRow, workspace: Any) -> None:
        await seed_project_template(workspace, template)

    return initialize
