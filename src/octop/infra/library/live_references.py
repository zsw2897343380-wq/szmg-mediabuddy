"""Refresh library sources in dashboard reference envelopes before each send."""

from __future__ import annotations

import hashlib
import json

from octop.i18n import tr
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.library.service import LibraryService
from octop.infra.projects import ProjectService
from octop.infra.references import document_reference
from octop.infra.users.identity import User

# Matches dashboard/src/utils/mediaReference.ts. Old non-library snapshots stay intact.
BATCH_MARKER = "\n\n【Octop 业务引用 v2】\n"
SINGLE_MARKER = "\n\n【MediaBuddy 引用快照 v1】\n"


def refresh_references(services: SharedServices, user: User, text: str) -> str:
    marker = max((BATCH_MARKER, SINGLE_MARKER), key=text.rfind)
    prefix, separator, tail = text.rpartition(marker)
    scope, newline, raw = tail.partition("\n")
    if not separator or not newline:
        return text
    try:
        data = json.loads(raw)
    except (ValueError, RecursionError):
        return text
    if not isinstance(data, dict) or not isinstance(data.get("allowWeb"), bool):
        return text
    items = data.get("snapshots") if marker == BATCH_MARKER else [data.get("snapshot")]
    if not isinstance(items, list) or not 1 <= len(items) <= 8:
        return text
    changed = False
    for item in items:
        if not isinstance(item, dict):
            continue
        source = item.get("sourceId")
        if not isinstance(source, str) or not source:
            continue
        if item.get("kind") == "project" and source.startswith("project-library:"):
            project_id, _, item_id = source.removeprefix("project-library:").partition(":")
            if not project_id or not item_id:
                raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
            name, content = ProjectService(services).reference_source(project_id, user, item_id)
        elif item.get("kind") == "library":
            row, content = LibraryService(services).download(user.id, source)
            name = row.name
        else:
            continue
        doc = document_reference(name, content)
        label = tr(
            "library_reference.excerpt" if doc.truncated else "library_reference.content",
            user.locale,
        )
        kind = item["kind"]
        item.clear()
        item.update(
            kind=kind,
            sourceId=source,
            title=name,
            version=hashlib.sha256(content).hexdigest(),
            fields={tr("library_reference.source", user.locale): name, label: doc.content},
        )
        changed = True
    if not changed:
        return text
    encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if len(encoded.encode()) > 256 * 1024:
        raise OctopError.localized(ErrorCode.SLASH_BAD_ARGS)
    return prefix + marker + scope + newline + encoded
