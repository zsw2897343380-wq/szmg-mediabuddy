"""Library artifact selection is limited to ordinary relative content paths."""

from __future__ import annotations

import pytest

from octop.infra.errors import ErrorCode, OctopError
from octop.infra.library.artifacts import artifact_path


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("", "."),
        ("/", "."),
        (".", "."),
        ("./report.txt", "report.txt"),
        ("/reports/result.txt", "reports/result.txt"),
        ("reports\\result.txt", "reports/result.txt"),
        ("reports//./结果.png", "reports/结果.png"),
        ("reports/annual.v2.csv", "reports/annual.v2.csv"),
    ],
)
def test_normal_content_paths_are_normalized(value: str, expected: str) -> None:
    assert artifact_path(value) == expected


@pytest.mark.parametrize(
    "value",
    [
        "..",
        "../outside.txt",
        "reports/../../outside.txt",
        "reports\\..\\outside.txt",
        ".env",
        "reports/.env",
        ".octop/auth/token.json",
        "reports/.hidden/result.txt",
        ".git/config",
        "C:/private.txt",
        "notes.txt:secret",
        "file:///private.txt",
        "notes\x00.txt",
    ],
)
def test_private_and_escaping_paths_are_rejected_and_filtered(value: str) -> None:
    with pytest.raises(OctopError) as error:
        artifact_path(value)
    assert error.value.code == ErrorCode.FORBIDDEN
    assert artifact_path(value, strict=False) is None
