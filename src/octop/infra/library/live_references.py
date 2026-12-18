"""Refresh library sources in dashboard reference envelopes before each send."""

from __future__ import annotations

import hashlib
import json

from octop.i18n import tr
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.library.versions import Versions
from octop.infra.projects import ProjectService
from octop.infra.references import document_text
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
            if ProjectService(services).library_role(project_id, user) == "viewer":
                raise OctopError.localized(ErrorCode.FORBIDDEN)
            versions = Versions(services, user, item_id, project_id)
        elif item.get("kind") == "library":
            versions = Versions(services, user, source, None)
        else:
            continue
        pinned = item.get("pinnedVersion")
        offset = item.get("offset", 0)
        if (
            (pinned is not None and (not isinstance(pinned, str) or not pinned))
            or type(offset) is not int
            or offset < 0
        ):
            raise OctopError.localized(ErrorCode.SLASH_BAD_ARGS)
        revision = pinned or versions.history().versions[0].version_id
        name = versions.row.name
        content = versions.read(revision)
        body = document_text(name, content)
        if offset and offset >= len(body):
            raise OctopError.localized(ErrorCode.LIBRARY_ITEM_NOT_FOUND)
        excerpt = body[offset : offset + (4000 if "offset" in item else 20000)]
        position: dict[str, object] = {
            "revisionId": revision,
            "paragraph": body.count("\n", 0, offset) + 1,
        }
        if pinned:
            position["pinnedVersion"] = pinned
        if "offset" in item:
            position["offset"] = offset
        label = tr(
            "library_reference.excerpt"
            if len(excerpt) < len(body)
            else "library_reference.content",
            user.locale,
        )
        kind = item["kind"]
        item.clear()
        item.update(
            kind=kind,
            sourceId=source,
            title=name,
            version=hashlib.sha256(content).hexdigest(),
            fields={tr("library_reference.source", user.locale): name, label: excerpt},
            **position,
        )
        changed = True
    if not changed:
        return text
    encoded = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if len(encoded.encode()) > 256 * 1024:
        raise OctopError.localized(ErrorCode.SLASH_BAD_ARGS)
    return prefix + marker + scope + newline + encoded
