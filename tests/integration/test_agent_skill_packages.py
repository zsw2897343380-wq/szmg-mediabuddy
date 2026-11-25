"""Integration coverage for agent-mounted global skill packages."""

from __future__ import annotations

from typing import Any

from tests.support.auth import create_agent, create_user

PACKAGE_SKILL = """---
name: pdf-reader
description: Read PDF documents
---
# PDF Reader
"""


async def _create_package_with_skill(client: Any, auth: dict[str, str]) -> str:
    package = await client.post(
        "/api/skill-packages",
        headers=auth,
        json={"name": "Office"},
    )
    assert package.status_code == 200, package.text
    package_id = package.json()["id"]
    skill = await client.post(
        f"/api/skill-packages/{package_id}/skills",
        headers=auth,
        json={"name": "pdf-reader", "content": PACKAGE_SKILL},
    )
    assert skill.status_code == 200, skill.text
    return package_id


async def test_mount_package_lists_skills_and_allows_disabling(env_with_agent: Any) -> None:
    client, _server, auth, agent_id = env_with_agent
    package_id = await _create_package_with_skill(client, auth)

    mounted = await client.put(
        f"/api/agents/{agent_id}/skill-packages",
        headers=auth,
        json={"package_ids": [package_id]},
    )
    assert mounted.status_code == 200, mounted.text
    assert mounted.json() == {"package_ids": [package_id]}

    packages = await client.get(f"/api/agents/{agent_id}/skill-packages", headers=auth)
    assert packages.status_code == 200, packages.text
    assert packages.json() == {
        "package_ids": [package_id],
        "packages": [
            {
                "id": package_id,
                "name": "Office",
                "description": "",
                "skills": [
                    {
                        "slug": "pdf-reader",
                        "name": "pdf-reader",
                        "description": "Read PDF documents",
                        "path": "skills/pdf-reader/SKILL.md",
                        "kind": "package",
                        "package_id": package_id,
                    }
                ],
            }
        ],
    }

    skills = await client.get(f"/api/agents/{agent_id}/skills", headers=auth)
    assert skills.status_code == 200, skills.text
    assert any(skill["slug"] == "pdf-reader" for skill in skills.json()), skills.json()
    package_skill = next(skill for skill in skills.json() if skill["slug"] == "pdf-reader")
    assert package_skill["kind"] == "package"
    assert package_skill["enabled"] is True

    disabled = await client.post(
        f"/api/agents/{agent_id}/skills/pdf-reader/disable",
        headers=auth,
    )
    assert disabled.status_code == 204, disabled.text
    skills = await client.get(f"/api/agents/{agent_id}/skills", headers=auth)
    package_skill = next(skill for skill in skills.json() if skill["slug"] == "pdf-reader")
    assert package_skill["enabled"] is False


async def test_package_only_skill_rejects_workspace_writes(env_with_agent: Any) -> None:
    client, _server, auth, agent_id = env_with_agent
    package_id = await _create_package_with_skill(client, auth)
    mounted = await client.put(
        f"/api/agents/{agent_id}/skill-packages",
        headers=auth,
        json={"package_ids": [package_id]},
    )
    assert mounted.status_code == 200, mounted.text

    requests = [
        client.post(
            f"/api/agents/{agent_id}/skills",
            headers=auth,
            json={"name": "pdf-reader", "content": PACKAGE_SKILL},
        ),
        client.put(
            f"/api/agents/{agent_id}/skills/pdf-reader",
            headers=auth,
            json={"content": PACKAGE_SKILL},
        ),
        client.delete(f"/api/agents/{agent_id}/skills/pdf-reader", headers=auth),
    ]
    for request in requests:
        response = await request
        assert response.status_code == 403, response.text
        assert response.json()["error"]["code"] == "FORBIDDEN"


async def test_package_only_skill_rejects_push_until_copied(env_with_agent: Any) -> None:
    client, _server, auth, agent_id = env_with_agent
    package_id = await _create_package_with_skill(client, auth)
    target = await client.post(
        "/api/skill-packages",
        headers=auth,
        json={"name": "Push target"},
    )
    assert target.status_code == 200, target.text
    target_id = target.json()["id"]

    mounted = await client.put(
        f"/api/agents/{agent_id}/skill-packages",
        headers=auth,
        json={"package_ids": [package_id]},
    )
    assert mounted.status_code == 200, mounted.text

    forbidden = await client.post(
        f"/api/agents/{agent_id}/skills/pdf-reader/push-to-package",
        headers=auth,
        json={"package_id": target_id},
    )
    assert forbidden.status_code == 403, forbidden.text
    assert forbidden.json()["error"]["code"] == "FORBIDDEN"

    copied = await client.post(
        f"/api/agents/{agent_id}/skill-packages/{package_id}/copy",
        headers=auth,
        json={"skill_slugs": ["pdf-reader"]},
    )
    assert copied.status_code == 200, copied.text

    pushed = await client.post(
        f"/api/agents/{agent_id}/skills/pdf-reader/push-to-package",
        headers=auth,
        json={"package_id": target_id},
    )
    assert pushed.status_code == 200, pushed.text
    assert pushed.json() == {"package_id": target_id, "slug": "pdf-reader"}


async def test_company_catalog_single_skill_install_is_user_scoped(env_with_provider: Any) -> None:
    client, _server, admin_auth = env_with_provider
    alice_auth = await create_user(client, admin_auth, username="alice")
    bob_auth = await create_user(client, admin_auth, username="bob")
    package_id = await _create_package_with_skill(client, admin_auth)
    sibling = await client.post(
        f"/api/skill-packages/{package_id}/skills",
        headers=admin_auth,
        json={"name": "writer", "content": "---\nname: writer\n---\n# Writer"},
    )
    assert sibling.status_code == 200, sibling.text
    shared = await client.patch(
        f"/api/skill-packages/{package_id}",
        headers=admin_auth,
        json={"shared": True, "visibility": "all", "group_ids": [], "copy_policy": "snapshot"},
    )
    assert shared.status_code == 200, shared.text

    # Newly logged-in regular users see the same source before owning any expert.
    for auth in (alice_auth, bob_auth):
        catalog = await client.get("/api/skill-packages", headers=auth)
        assert catalog.status_code == 200, catalog.text
        row = next(row for row in catalog.json() if row["id"] == package_id)
        assert row["shared"] is True
        assert row["can_copy"] is True
        assert row["can_write"] is False
        detail = await client.get(f"/api/skill-packages/{package_id}", headers=auth)
        assert {skill["slug"] for skill in detail.json()["skills"]} == {"pdf-reader", "writer"}

    alice_agent = await create_agent(client, alice_auth, name="Alice installer")
    bob_agent = await create_agent(client, bob_auth, name="Bob installer")
    copied = await client.post(
        f"/api/agents/{alice_agent}/skill-packages/{package_id}/copy",
        headers=alice_auth,
        json={"skill_slugs": ["pdf-reader"], "overwrite": False},
    )
    assert copied.status_code == 200, copied.text
    assert copied.json() == {"copied": ["pdf-reader"]}
    alice_skills = (
        await client.get(f"/api/agents/{alice_agent}/skills", headers=alice_auth)
    ).json()
    assert any(
        row.get("slug") == "pdf-reader" and row["kind"] == "workspace" for row in alice_skills
    )
    assert not any(row.get("slug") == "writer" for row in alice_skills)
    bob_skills = (await client.get(f"/api/agents/{bob_agent}/skills", headers=bob_auth)).json()
    assert not any(row.get("slug") in {"pdf-reader", "writer"} for row in bob_skills)

    foreign = await client.post(
        f"/api/agents/{alice_agent}/skill-packages/{package_id}/copy",
        headers=bob_auth,
        json={"skill_slugs": ["writer"], "overwrite": False},
    )
    assert foreign.status_code == 403, foreign.text
    source_write = await client.put(
        f"/api/skill-packages/{package_id}/skills/pdf-reader",
        headers=alice_auth,
        json={"content": "# Modified"},
    )
    assert source_write.status_code == 403, source_write.text
    repeated = await client.post(
        f"/api/agents/{alice_agent}/skill-packages/{package_id}/copy",
        headers=alice_auth,
        json={"skill_slugs": ["pdf-reader"], "overwrite": False},
    )
    assert repeated.status_code == 409, repeated.text
