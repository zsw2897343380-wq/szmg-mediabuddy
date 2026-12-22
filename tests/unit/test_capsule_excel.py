from io import BytesIO

import pytest
from openpyxl import Workbook, load_workbook

from octop.infra.chat_starters.spreadsheet import export, parse, preview


def workbook(*rows):
    book = Workbook()
    for row in rows:
        book.active.append(row)
    f = BytesIO()
    book.save(f)
    return f.getvalue()


def test_preview():
    data = workbook(
        ["部门", "手机号"],
        ["A", 13800138000],
        ["B", "+86 13800138000"],
        ["C", "invalid"],
        ["D", "13900139000"],
    )
    rows, issues = parse(data, "add", lambda _: None)
    assert issues == [(3, "duplicate"), (4, "invalid")]
    assert rows[0] == ("13800138000", "", "A", "")
    assert preview(rows, issues, {"13800138000", "13700137000"}, "replace") == {
        "total": 4,
        "duplicate": 1,
        "invalid": 1,
        "valid": 2,
        "existing": 1,
        "removed": 1,
        "added": 1,
    }
    assert list(load_workbook(BytesIO(export("zh", issues))).active.values)[1] == (3, "文件内重复")
    assert parse(export("en"), "remove", lambda _: None) == ([], [])
    with pytest.raises(ValueError):
        parse(workbook(["Name"], ["Alice"]), "replace", lambda _: None)
