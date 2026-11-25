"""The company GitLab runner contract is preserved on the new main-based branch."""

from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parents[2]
ENVIRONMENTS = ["dev", "testing", "staging", "prod"]


def test_gitlab_legacy_deployment_metadata_exists_with_exact_name() -> None:
    # The Linux runner expects this extensionless, case-sensitive filename.
    assert "ReadMe" in {path.name for path in REPO.iterdir() if path.is_file()}
    assert (REPO / "ReadMe").read_text(encoding="utf-8").splitlines() == [
        "Project = mediabuddy",
        "Type = manual",
    ]


@pytest.mark.parametrize("environment", ENVIRONMENTS)
def test_gitlab_keeps_legacy_tag_and_runner_contract(environment: str) -> None:
    pipeline = yaml.safe_load((REPO / ".gitlab-ci.yml").read_text(encoding="utf-8"))
    assert pipeline["stages"] == ENVIRONMENTS
    assert set(pipeline) == {"stages", *ENVIRONMENTS}
    job = pipeline[environment]
    assert job["stage"] == environment
    assert job["only"] == [f"/{environment}-.*$/"]
    assert job["except"] == ["branches"]
    assert job["tags"] == [f"{environment}-runner"]
    assert job["script"] == [
        "/bin/cp ~/bin/deploy.sh .",
        f"/bin/sh deploy.sh install  {environment}  ${{CI_COMMIT_TAG}}  ${{CUSTOM_TAG}}",
    ]


def test_root_dockerfile_keeps_legacy_port_with_current_source_paths() -> None:
    text = (REPO / "Dockerfile").read_text(encoding="utf-8")
    assert "OCTOP_PORT=8080" in text
    assert "EXPOSE 8080" in text
    assert "http://localhost:${OCTOP_PORT:-8080}/api/health" in text
    assert "COPY deploy/docker/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh" in text
    assert "./src/octop/infra/control/desktop/scripts/linux" in text
    assert (REPO / "src/octop/infra/control/desktop/scripts/linux").is_dir()
    assert "COPY docker/docker-entrypoint.sh" not in text
    assert "./src/octop/infra/desktop/scripts/linux" not in text
    assert "COPY pyproject.toml uv.lock README.md LICENSE ./" in text
    assert "uv sync --frozen --no-dev --extra browser" in text
    assert "ARG NODE_MAX_OLD_SPACE_SIZE=4096" in text


def test_docker_context_excludes_local_preview_and_test_data() -> None:
    patterns = set((REPO / ".dockerignore").read_text(encoding="utf-8").splitlines())
    assert {".tools", ".tools-sdk", ".test-tmp", "pytest-of-Administrator"} <= patterns
