"""Default chat works for existing empty accounts without visiting the expert market."""

from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import AsyncMock, patch

from tests.support.auth import create_user


async def test_default_agent_for_empty_user_is_private_and_idempotent(env: Any) -> None:
    client, server, admin = env
    alice = await create_user(client, admin, username="empty-chat")
    owned = (await client.get("/api/agents", headers=alice)).json()
    for row in owned:
        if row["is_owner"]:
            response = await client.delete(f"/api/agents/{row['agent_id']}", headers=alice)
            assert response.status_code == 204, response.text
    with patch(
        "octop.infra.agents.experts.default_agent.materialize_market_expert",
        new_callable=AsyncMock,
        return_value=True,
    ):
        first, second = await asyncio.gather(
            client.post("/api/agents/default", headers=alice),
            client.post("/api/agents/default", headers=alice),
        )
    assert first.status_code == second.status_code == 200, (first.text, second.text)
    assert first.json()["agent_id"] == second.json()["agent_id"]
    assert first.json()["template_name"] == "general-assistant"
    assert first.json()["is_owner"] is True
    assert first.json()["is_shared"] is False
    owned = (await client.get("/api/agents", headers=alice)).json()
    assert len([row for row in owned if row["is_owner"]]) == 1
    bob = await create_user(client, admin, username="other-chat")
    other = await client.post("/api/agents/default", headers=bob)
    assert other.status_code == 200
    assert other.json()["agent_id"] != first.json()["agent_id"]
    assert (
        await client.get(f"/api/agents/{first.json()['agent_id']}", headers=bob)
    ).status_code == 403


async def test_existing_agent_is_reused(env_with_agent: Any) -> None:
    client, server, auth, _ = env_with_agent
    before = (await client.get("/api/agents", headers=auth)).json()
    response = await client.post("/api/agents/default", headers=auth)
    assert response.status_code == 200
    assert response.json()["agent_id"] in {row["agent_id"] for row in before}
    after = (await client.get("/api/agents", headers=auth)).json()
    assert len(before) == len(after)
