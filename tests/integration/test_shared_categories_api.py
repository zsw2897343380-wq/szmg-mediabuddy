"""Configured categories control publication and retain stable assignments."""

import base64
from typing import Any
from urllib.parse import quote

from octop.api.app import build_app
from tests.support.auth import create_user


async def test_move_legacy_chinese_secondary_category_id(env: Any) -> None:
    client, server, admin = env
    with server.services.db.transaction() as conn:
        for name, order in (("推荐", 10), ("播客与音频", 20)):
            conn.execute(
                "INSERT INTO shared_skill_categories"
                "(category_id, category_key, parent_id, name, sort_order) "
                "VALUES (?, ?, '媒体技能', ?, ?)",
                (f"媒体技能:{name}", name, name, order),
            )

    category_id = quote("媒体技能:推荐", safe="")
    response = await client.post(
        f"/api/shared-categories/skills/{category_id}/move",
        headers=admin,
        json={"direction": "down"},
    )
    assert response.status_code == 200
    children = [row["category_id"] for row in response.json() if row["parent_id"] == "媒体技能"]
    assert children == ["媒体技能:播客与音频", "媒体技能:推荐"]
    reordered = await client.put(
        "/api/shared-categories/skills/order",
        headers=admin,
        json={
            "parent_id": "媒体技能",
            "category_ids": ["媒体技能:推荐", "媒体技能:播客与音频"],
        },
    )
    assert reordered.status_code == 200
    assert [row["category_id"] for row in reordered.json() if row["parent_id"] == "媒体技能"] == [
        "媒体技能:推荐",
        "媒体技能:播客与音频",
    ]


async def test_reorder_complete_sibling_group_atomically(env: Any) -> None:
    client, _, admin = env
    manager = await create_user(
        client, admin, username="reorder-skills", permissions=["shared_skills_manage"]
    )
    viewer = await create_user(client, admin, username="reorder-viewer", permissions=[])
    path = "/api/shared-categories/skills"
    parent = (await client.post(path, headers=manager, json={"name": "Reorder root"})).json()
    first = (
        await client.post(
            path, headers=manager, json={"name": "First child", "parent_id": parent["category_id"]}
        )
    ).json()
    second = (
        await client.post(
            path, headers=manager, json={"name": "Second child", "parent_id": parent["category_id"]}
        )
    ).json()
    other = (await client.post(path, headers=manager, json={"name": "Other root"})).json()
    order_path = f"{path}/order"
    body = {
        "parent_id": parent["category_id"],
        "category_ids": [second["category_id"], first["category_id"]],
    }
    assert (await client.put(order_path, headers=viewer, json=body)).status_code == 403
    reordered = await client.put(order_path, headers=manager, json=body)
    assert reordered.status_code == 200
    children = [
        row["category_id"] for row in reordered.json() if row["parent_id"] == parent["category_id"]
    ]
    assert children == body["category_ids"]

    for bad_ids in (
        [second["category_id"]],
        [second["category_id"], second["category_id"]],
        [second["category_id"], other["category_id"]],
    ):
        rejected = await client.put(
            order_path,
            headers=manager,
            json={"parent_id": parent["category_id"], "category_ids": bad_ids},
        )
        assert rejected.status_code == 400
        current = (await client.get(path, headers=manager)).json()
        assert [
            row["category_id"] for row in current if row["parent_id"] == parent["category_id"]
        ] == body["category_ids"]

    roots = [row["category_id"] for row in reordered.json() if row["parent_id"] is None]
    reversed_roots = list(reversed(roots))
    root_reorder = await client.put(
        order_path,
        headers=manager,
        json={"parent_id": None, "category_ids": reversed_roots},
    )
    assert root_reorder.status_code == 200
    assert [
        row["category_id"] for row in root_reorder.json() if row["parent_id"] is None
    ] == reversed_roots


async def test_expert_reorder_uses_expert_permission(env: Any) -> None:
    client, _, admin = env
    manager = await create_user(
        client, admin, username="reorder-experts", permissions=["shared_experts_manage"]
    )
    path = "/api/shared-categories/experts"
    await client.post(path, headers=manager, json={"name": "Expert order A"})
    await client.post(path, headers=manager, json={"name": "Expert order B"})
    rows = (await client.get(path, headers=manager)).json()
    roots = [row["category_id"] for row in rows if row["parent_id"] is None]
    body = {"parent_id": None, "category_ids": list(reversed(roots))}
    assert (
        await client.put("/api/shared-categories/skills/order", headers=manager, json=body)
    ).status_code == 403
    response = await client.put(f"{path}/order", headers=manager, json=body)
    assert response.status_code == 200
    assert [row["category_id"] for row in response.json() if row["parent_id"] is None] == body[
        "category_ids"
    ]


async def test_skill_categories_are_ordered_and_required_for_publication(env: Any) -> None:
    client, server, admin = env
    schema = build_app(server).openapi()
    category_doc = schema["paths"]["/api/shared-categories/{kind}"]["post"]
    assert category_doc["summary"] == "Create a shared category"
    assert "requestBody" in category_doc
    reorder_doc = schema["paths"]["/api/shared-categories/{kind}/order"]["put"]
    assert reorder_doc["summary"] == "Reorder shared categories within one level"
    assert "requestBody" in reorder_doc
    viewer = await create_user(client, admin, username="category-viewer", permissions=[])
    manager = await create_user(
        client, admin, username="category-manager", permissions=["shared_skills_manage"]
    )
    path = "/api/shared-categories/skills"
    assert (await client.get(path, headers=viewer)).status_code == 200
    assert (await client.post(path, headers=viewer, json={"name": "Denied"})).status_code == 403
    first = (await client.post(path, headers=manager, json={"name": "First"})).json()
    second = (await client.post(path, headers=manager, json={"name": "Second"})).json()
    duplicate = await client.post(path, headers=manager, json={"name": "First"})
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "SHARED_CATEGORY_DUPLICATE"
    child = (
        await client.post(
            path, headers=manager, json={"name": "Writing", "parent_id": first["category_id"]}
        )
    ).json()
    assert child["parent_id"] == first["category_id"]
    moved = await client.post(
        f"{path}/{second['category_id']}/move", headers=manager, json={"direction": "up"}
    )
    assert moved.status_code == 200
    assert [row["category_id"] for row in moved.json() if row["parent_id"] is None][:2] == [
        second["category_id"],
        first["category_id"],
    ] or [row["category_id"] for row in moved.json() if row["parent_id"] is None][-2:] == [
        second["category_id"],
        first["category_id"],
    ]
    renamed = await client.put(
        f"{path}/{child['category_id']}", headers=manager, json={"name": "Editing"}
    )
    assert renamed.status_code == 200
    assert (
        next(row for row in renamed.json() if row["category_id"] == child["category_id"])[
            "category_key"
        ]
        == child["category_key"]
    )

    skill = {
        "slug": "category-test",
        "primary_category": first["category_key"],
        "category": child["category_key"],
        "files": [
            {
                "path": "SKILL.md",
                "content_base64": base64.b64encode(
                    b"---\nname: Category test\n---\nContent"
                ).decode(),
            }
        ],
    }
    assert (await client.post("/api/shared-skills", headers=manager, json=skill)).status_code == 200
    invalid = await client.post(
        "/api/shared-skills",
        headers=manager,
        json={**skill, "slug": "invalid", "category": "missing"},
    )
    assert invalid.status_code == 400
    assert invalid.json()["error"]["code"] == "SHARED_CATEGORY_INVALID"
    child_in_use = await client.delete(f"{path}/{child['category_id']}", headers=manager)
    assert child_in_use.status_code == 409
    assert child_in_use.json()["error"]["code"] == "SHARED_CATEGORY_IN_USE"
    root_in_use = await client.delete(f"{path}/{first['category_id']}", headers=manager)
    assert root_in_use.status_code == 409
    assert root_in_use.json()["error"]["code"] == "SHARED_CATEGORY_IN_USE"


async def test_expert_categories_have_separate_permissions_and_delete_unused(env: Any) -> None:
    client, _, admin = env
    manager = await create_user(
        client, admin, username="expert-category-manager", permissions=["shared_experts_manage"]
    )
    path = "/api/shared-categories/experts"
    assert (
        await client.post("/api/shared-categories/skills", headers=manager, json={"name": "No"})
    ).status_code == 403
    root = (await client.post(path, headers=manager, json={"name": "Custom"})).json()
    child = (
        await client.post(
            path, headers=manager, json={"name": "Sub", "parent_id": root["category_id"]}
        )
    ).json()
    assert (
        await client.delete(f"{path}/{root['category_id']}", headers=manager)
    ).status_code == 409
    assert (
        await client.delete(f"{path}/{child['category_id']}", headers=manager)
    ).status_code == 204
    assert (
        await client.delete(f"{path}/{root['category_id']}", headers=manager)
    ).status_code == 204
