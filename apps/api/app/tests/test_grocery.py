from __future__ import annotations

from collections.abc import Callable

from fastapi.testclient import TestClient


def test_category_routing_and_combined_quantities(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    base = "/api/v1/grocery-lists"
    prefs = {"stores": {"produce": "aldi", "grains": "walmart"}, "view": "store"}
    assert client.patch(base + "/preferences", headers=auth_headers, json=prefs).status_code == 200
    for title, text in (("Soup", "1 lb chicken breast"), ("Grill", "2 lbs chicken breast")):
        recipe = client.post(
            "/api/v1/recipes",
            headers=auth_headers,
            json={
                "name": title,
                "servings": 1,
                "ingredients": [{"original_text": text}, {"original_text": "1/2 cup rice"}],
            },
        ).json()
        added = client.post(
            "/api/v1/weekly-plans/current/slots",
            headers=auth_headers,
            json={"recipe_id": recipe["id"], "servings": 1},
        )
        assert added.status_code == 200
    current = client.post(base + "/current/regenerate", headers=auth_headers).json()
    assert current["view"] == "store"
    assert len(current["items"]) == 2
    items = {item["normalized_name"]: item for item in current["items"]}
    assert items["chicken breast"]["quantity"] == 3
    assert items["rice"]["quantity"] == 1
    assert len(current["recipe_groups"]) == 2
    assert items["chicken breast"]["retailer_search_url"].endswith("?q=chicken+breast")
    client.post(
        base + "/current/items",
        headers=auth_headers,
        json={"display_name": "2 lbs red apples", "category": "produce"},
    )
    current = client.get(base + "/current", headers=auth_headers).json()
    apples = next(i for i in current["items"] if i["normalized_name"] == "red apples")
    assert apples["quantity"] == 2 and apples["unit"] == "lbs"
    assert apples["retailer_search_url"] == "https://www.aldi.us/store/aldi/search/red%20apples"
    assert (
        client.patch(
            base + "/preferences",
            headers=auth_headers,
            json={"item": "rice", "category": "produce"},
        ).status_code
        == 200
    )
    updated = client.get(base + "/current", headers=auth_headers).json()
    assert (
        next(i for i in updated["items"] if i["normalized_name"] == "rice")["retailer_name"]
        == "aldi"
    )


def test_grocery_aggregates_selected_recipe(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    recipe = client.post(
        "/api/v1/recipes",
        headers=auth_headers,
        json={
            "name": "Rice dinner",
            "photo_url": "https://example.com/rice.jpg",
            "servings": 4,
            "ingredients": [{"original_text": "2 cups rice"}],
            "instructions": [{"step_number": 1, "text": "Cook rice"}],
        },
    ).json()
    client.post(
        "/api/v1/recipes/swipes",
        headers=auth_headers,
        json={"recipe_id": recipe["id"], "action": "add", "session_id": "s1"},
    )
    grocery = client.post("/api/v1/grocery-lists/current/regenerate", headers=auth_headers)
    assert grocery.status_code == 200
    assert grocery.json()["items"][0]["normalized_name"] == "rice"


def test_pantry_creation_requires_a_grocery_row(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    pantry = client.post(
        "/api/v1/grocery-lists/pantry",
        headers=auth_headers,
        json={"normalized_name": "Salt", "category": "pantry"},
    )
    assert pantry.status_code == 409
    assert client.get("/api/v1/grocery-lists/pantry", headers=auth_headers).json() == []

    recipe = client.post(
        "/api/v1/recipes",
        headers=auth_headers,
        json={
            "name": "Salted rice",
            "photo_url": "https://example.com/rice.jpg",
            "servings": 4,
            "ingredients": [{"original_text": "2 cups rice"}, {"original_text": "1 tsp salt"}],
            "instructions": [{"step_number": 1, "text": "Cook rice"}],
        },
    ).json()
    client.post(
        "/api/v1/recipes/swipes",
        headers=auth_headers,
        json={"recipe_id": recipe["id"], "action": "add", "session_id": "s1"},
    )
    grocery = client.post("/api/v1/grocery-lists/current/regenerate", headers=auth_headers).json()
    assert {item["normalized_name"] for item in grocery["items"]} == {"salt", "rice"}
    salt = next(item for item in grocery["items"] if item["normalized_name"] == "salt")
    pantry = client.post(
        f"/api/v1/grocery-lists/items/{salt['id']}/pantry",
        headers=auth_headers,
        json={"coverage_mode": "enough", "normalized_name": "other"},
    )
    assert pantry.status_code == 200
    duplicate = client.post(
        "/api/v1/grocery-lists/pantry",
        headers=auth_headers,
        json={"normalized_name": "salt", "coverage_mode": "enough"},
    )
    assert duplicate.json()["id"] == pantry.json()["id"]

    added = client.post(
        "/api/v1/grocery-lists/current/items",
        headers=auth_headers,
        json={"display_name": "Paper towels", "quantity": 1, "unit": "pack"},
    )
    assert added.status_code == 200
    current = client.get("/api/v1/grocery-lists/current", headers=auth_headers).json()
    manual = next(item for item in current["items"] if item["display_name"] == "Paper towels")
    assert manual["match_status"] == "manual"
    assert "walmart.com" in manual["walmart_search_url"]
    assert current["retailer_display_name"] == "Walmart"
    assert "walmart.com" in manual["retailer_search_url"]


def test_preferred_grocery_retailer_changes_search_links(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    profile = client.get("/api/v1/profile", headers=auth_headers).json()
    profile["preferred_grocery_retailer"] = "publix"
    updated_profile = client.put("/api/v1/profile", headers=auth_headers, json=profile)
    assert updated_profile.status_code == 200

    added = client.post(
        "/api/v1/grocery-lists/current/items",
        headers=auth_headers,
        json={"display_name": "Chicken breast", "quantity": 1, "unit": "lb"},
    )
    assert added.status_code == 200

    current = client.get("/api/v1/grocery-lists/current", headers=auth_headers).json()
    manual = next(item for item in current["items"] if item["display_name"] == "Chicken breast")
    assert current["retailer_display_name"] == "Publix"
    assert manual["retailer_display_name"] == "Publix"
    assert "publix.com/search/products" in manual["retailer_search_url"]
    assert "walmart.com" in manual["walmart_search_url"]


def test_grocery_item_update_is_account_scoped(
    client: TestClient, auth_headers: dict[str, str], grant_basic_access: Callable[[str], object]
) -> None:
    added = client.post(
        "/api/v1/grocery-lists/current/items",
        headers=auth_headers,
        json={"display_name": "Foil", "quantity": 1, "unit": "roll"},
    )
    assert added.status_code == 200
    other = client.post(
        "/api/v1/auth/register",
        json={
            "email": "other-shopper@example.com",
            "password": "change-me-123",
            "terms_accepted": True,
            "privacy_accepted": True,
        },
    )
    grant_basic_access("other-shopper@example.com")
    other_headers = {"Authorization": f"Bearer {other.json()['access_token']}"}

    blocked_patch = client.patch(
        f"/api/v1/grocery-lists/items/{added.json()['id']}",
        headers=other_headers,
        json={"is_checked": True},
    )
    blocked_delete = client.delete(
        f"/api/v1/grocery-lists/items/{added.json()['id']}", headers=other_headers
    )

    assert blocked_patch.status_code == 404
    assert blocked_delete.status_code == 404


def test_only_product_in_retailer_query(client: TestClient, auth_headers: dict[str, str]) -> None:
    base = "/api/v1/grocery-lists/current"
    for name in ("2 (15 oz) cans of black beans", "milk, 32 fl oz", "2% milk"):
        assert (
            client.post(
                base + "/items", headers=auth_headers, json={"display_name": name}
            ).status_code
            == 200
        )
    items = {
        item["display_name"]: item
        for item in client.get(base, headers=auth_headers).json()["items"]
    }
    assert items["black beans"]["quantity"] == 2
    assert items["black beans"]["unit"] == "cans (15 oz)"
    assert items["black beans"]["retailer_search_url"].endswith("?q=black+beans")
    assert items["milk"]["retailer_search_url"].endswith("?q=milk")
    assert items["2% milk"]["retailer_search_url"].endswith("?q=2%25+milk")
