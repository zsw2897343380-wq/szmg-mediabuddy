from unittest.mock import AsyncMock

import pytest

from octop.infra.agents.project_templates import project_template, seed_project_template


async def test_partial_seed_retries_only_missing_files_and_marks_success_last():
    files = {"project/brief.md": "Keep my brief"}
    workspace = AsyncMock()
    workspace.aread_text.side_effect = lambda path: files.get(path)
    failed = False

    async def write(path, content, **kwargs):
        nonlocal failed
        if path.endswith("sample.md") and not failed:
            failed = True
            raise OSError("temporary failure")
        files[path] = content

    workspace.awrite_text.side_effect = write
    template = project_template("product", "zh")
    with pytest.raises(OSError):
        await seed_project_template(workspace, template)
    assert ".octop/project-template.json" not in files
    assert files["project/brief.md"] == "Keep my brief"
    await seed_project_template(workspace, template)
    assert files["project/brief.md"] == "Keep my brief"
    assert {file.path for file in template.files} <= files.keys()
    assert workspace.awrite_text.call_args.args[0] == ".octop/project-template.json"


async def test_completed_seed_does_not_restore_deleted_files():
    workspace = AsyncMock()
    workspace.aread_text.return_value = "{}"
    await seed_project_template(workspace, project_template("testing", "en"))
    workspace.awrite_text.assert_not_called()
