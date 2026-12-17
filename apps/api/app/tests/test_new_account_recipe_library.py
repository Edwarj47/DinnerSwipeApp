from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.entities import Household, HouseholdMember, HouseholdRecipe, Recipe, User
from app.services.account_preferences import STARTER_RECIPES_KEY


def test_new_accounts_start_empty_without_deleting_starter_recipes(
    client: TestClient, db_session: Session, auth_headers: dict[str, str]
) -> None:
    starter = Recipe(name="Starter soup", validation_status="approved", content_hash="starter")
    db_session.add(starter)
    db_session.commit()
    registered = client.post(
        "/api/v1/auth/register",
        json={
            "email": "empty-library@example.com",
            "password": "change-me-123",
            "terms_accepted": True,
            "privacy_accepted": True,
        },
    )
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    for query in ("", "?collection=library", "?discover=true", "?collection=favorites"):
        assert client.get(f"/api/v1/recipes{query}", headers=headers).json() == []
    assert client.get(f"/api/v1/recipes/{starter.id}", headers=headers).status_code == 404
    assert client.get("/api/v1/recipes", headers=auth_headers).json()[0]["id"] == starter.id
    assert db_session.get(Recipe, starter.id) is not None

    assert (
        client.put(
            "/api/v1/profile", headers=headers, json={"notification_preferences": {}}
        ).status_code
        == 200
    )
    user = db_session.query(User).filter_by(email="empty-library@example.com").one()
    assert user.profile.notification_preferences[STARTER_RECIPES_KEY] is False
    assert client.get("/api/v1/recipes", headers=headers).json() == []

    created = client.post(
        "/api/v1/recipes",
        headers=headers,
        json={
            "name": "My new soup",
            "servings": 2,
            "accept_placeholder_photo": True,
        },
    )
    assert created.status_code == 200
    assert [item["id"] for item in client.get("/api/v1/recipes", headers=headers).json()] == [
        created.json()["id"]
    ]


def test_empty_library_does_not_hide_explicitly_shared_group_recipes(
    client: TestClient, db_session: Session
) -> None:
    registered = client.post(
        "/api/v1/auth/register",
        json={
            "email": "group-library@example.com",
            "password": "change-me-123",
            "terms_accepted": True,
            "privacy_accepted": True,
        },
    )
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    user = db_session.query(User).filter_by(email="group-library@example.com").one()
    group = Household(name="Shared kitchen", is_personal=False)
    shared = Recipe(name="Invited group soup", validation_status="approved", content_hash="shared")
    unshared = Recipe(
        name="Unshared starter", validation_status="approved", content_hash="unshared"
    )
    db_session.add_all([group, shared, unshared])
    db_session.flush()
    db_session.add_all(
        [
            HouseholdMember(user_id=user.id, household_id=group.id, role="member"),
            HouseholdRecipe(household_id=group.id, recipe_id=shared.id),
        ]
    )
    user.profile.household_id = group.id
    db_session.commit()
    assert [item["id"] for item in client.get("/api/v1/recipes", headers=headers).json()] == [
        shared.id
    ]


def test_custom_recipe_difficulty_validation(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    profile = client.get("/api/v1/profile", headers=auth_headers).json()
    for invalid in (
        ["easy"],
        ["Weekend", " weekend "],
        ["x" * 33],
        [1],
        "Easy",
        [str(i) for i in range(11)],
    ):
        profile["notification_preferences"] = {"recipe_difficulties": invalid}
        assert client.put("/api/v1/profile", headers=auth_headers, json=profile).status_code == 422
    profile["notification_preferences"] = {"recipe_difficulties": [" Weekend project "]}
    saved = client.put("/api/v1/profile", headers=auth_headers, json=profile)
    assert saved.status_code == 200
    assert saved.json()["notification_preferences"]["recipe_difficulties"] == ["Weekend project"]
