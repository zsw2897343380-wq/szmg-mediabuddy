"""Bounded first-sheet parsing and safe, row-number-only issue reports."""

from __future__ import annotations

from collections.abc import Callable
from io import BytesIO
from typing import Literal
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook

from octop.i18n import tr
from octop.infra.chat_starters.lists import mobile
from octop.infra.utils.locale import Locale

Operation = Literal["add", "replace", "remove"]
Entry = tuple[str, str, str, str]
Issue = tuple[int, str]
COLUMNS = ("mobile", "name", "department", "remark")
LIMIT = 100_000


def export(locale: Locale, issues: list[Issue] | None = None) -> bytes:
    book = Workbook(write_only=True)
    sheet = book.create_sheet()
    if issues is None:
        sheet.column_dimensions["A"].width = 21
        sheet.column_dimensions["A"].number_format = "@"
        sheet.append([tr("capsule_excel." + key, locale) for key in COLUMNS])
    else:
        sheet.column_dimensions["B"].width = 35
        sheet.append([tr("capsule_excel." + key, locale) for key in ("row", "reason")])
        for number, reason in issues:
            sheet.append([number, tr("capsule_excel." + reason, locale)])
    buf = BytesIO()
    book.save(buf)
    return buf.getvalue()


def parse(
    data: bytes, operation: Operation, progress: Callable[[int], None]
) -> tuple[list[Entry], list[Issue]]:
    stream = BytesIO(data)
    with ZipFile(stream) as archive:
        if sum(info.file_size for info in archive.infolist()) > 96 * 1024 * 1024:
            raise ValueError
    book = load_workbook(stream, read_only=True, keep_links=False)
    entries: list[Entry] = []
    errors: list[Issue] = []
    seen: set[str] = set()
    try:
        sheet = book.worksheets[0]
        size = sheet.max_row or LIMIT
        sheet.reset_dimensions()
        rows = sheet.iter_rows(max_col=32, values_only=True)
        header = next(rows)
        keys = [str(v or "").strip().lower() for v in header]
        indexes = []
        for key in COLUMNS:
            aliases = {tr("capsule_excel." + key, lang).lower() for lang in ("zh", "en")}
            if key == "mobile":
                aliases.update({"手机号码", "手机号（必填）", "电话", "phone"})
            matches = [idx for idx, label in enumerate(keys) if label in aliases]
            if len(matches) > 1 or (key == "mobile" and not matches):
                raise ValueError
            indexes.append(matches[0] if matches else None)
        for number, row in enumerate(rows, 2):
            if number > LIMIT + 1:
                raise ValueError
            if number % 5000 == 0:
                progress(min(85, number * 85 // max(1, size)))
            fields = [
                str(row[j]).strip() if j is not None and row[j] is not None else "" for j in indexes
            ]
            if not any(fields):
                continue
            raw, name, department, remark = fields
            phone = mobile(raw)
            if not phone:
                errors.append((number, "invalid"))
            elif phone in seen:
                errors.append((number, "duplicate"))
            elif operation != "remove" and (
                len(name) > 80 or len(department) > 120 or len(remark) > 300
            ):
                errors.append((number, "long"))
            else:
                seen.add(phone)
                entries.append((phone, name, department, remark))
    finally:
        book.close()
    return entries, errors


def preview(
    entries: list[Entry], errors: list[Issue], existing: set[str], operation: Operation
) -> dict[str, int]:
    overlap = sum(row[0] in existing for row in entries)
    duplicate = sum(issue[1] == "duplicate" for issue in errors)
    return {
        "total": len(entries) + len(errors),
        "valid": len(entries),
        "duplicate": duplicate,
        "invalid": len(errors) - duplicate,
        "existing": overlap,
        "added": 0 if operation == "remove" else len(entries) - overlap,
        "removed": overlap
        if operation == "remove"
        else len(existing) - overlap
        if operation == "replace"
        else 0,
    }
