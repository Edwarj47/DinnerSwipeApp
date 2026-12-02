from __future__ import annotations

import hashlib
from datetime import date, timedelta
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import MealMacroConfirmation, OfflineReceipt, UserSubscription
from app.models.nutrition import NutritionCalculation
from app.schemas.calculator import CalculatorSave
from app.schemas.common import (
    MacroEntryUpdate,
    MacroTargetIn,
    MealMacroConfirmationIn,
    RecipeNutrition,
)
from app.services.billing import PREMIUM_PLAN_KEY


def premium(db: Session) -> None:
    subscription = db.scalar(select(UserSubscription))
    assert subscription
    subscription.plan_key = PREMIUM_PLAN_KEY
    db.commit()


def test_recipe_sodium_scaling_history_and_legacy_edit(
    client: TestClient, auth_headers: dict[str, str], db_session: Session
) -> None:
    premium(db_session)
    recipe = client.post(
        "/api/v1/recipes",
        headers=auth_headers,
        json={
            "name": "Vegetable bowl",
            "servings": 4,
            "nutrition": {"calories": 300, "sodium_mg": 450},
        },
    )
    assert recipe.status_code == 200, recipe.text
    rid = recipe.json()["id"]
    logged = client.post(
        "/api/v1/macros/entries",
        headers=auth_headers,
        json={"recipe_id": rid, "servings_consumed": 1.5},
    )
    assert logged.status_code == 200, logged.text
    assert logged.json()["sodium_mg"] == 675
    # A five-nutrient client cannot erase a field it does not know about.
    old_edit = client.put(
        f"/api/v1/recipes/{rid}/nutrition", headers=auth_headers, json={"calories": 400}
    )
    assert old_edit.status_code == 200 and old_edit.json()["nutrition"]["sodium_mg"] == 450
    client.put(f"/api/v1/recipes/{rid}/nutrition", headers=auth_headers, json={"sodium_mg": 100})
    scaled = client.put(
        f"/api/v1/macros/entries/{logged.json()['id']}",
        headers=auth_headers,
        json={"servings_consumed": 2},
    )
    assert scaled.status_code == 200 and scaled.json()["sodium_mg"] == 900
    cleared = client.put(
        f"/api/v1/recipes/{rid}/nutrition", headers=auth_headers, json={"sodium_mg": None}
    )
    assert cleared.json()["nutrition"]["sodium_mg"] is None
    zero = client.put(
        f"/api/v1/recipes/{rid}/nutrition", headers=auth_headers, json={"sodium_mg": 0}
    )
    assert zero.json()["nutrition"]["sodium_mg"] == 0


def test_sodium_totals_distinguish_missing_zero_skipped_and_empty_days(
    client: TestClient, auth_headers: dict[str, str], db_session: Session
) -> None:
    premium(db_session)
    today = date.today()
    yesterday = today - timedelta(days=1)
    for values in [
        {"entry_name": "Soup", "meal_date": str(yesterday), "sodium_mg": 400},
        {"entry_name": "Unknown meal", "meal_date": str(yesterday)},
        {"entry_name": "Fruit", "meal_date": str(today), "sodium_mg": 0},
        {"entry_name": "Skipped", "meal_date": str(today), "status": "skipped", "sodium_mg": 900},
    ]:
        response = client.post("/api/v1/macros/entries", headers=auth_headers, json=values)
        assert response.status_code == 200, response.text
    summary = client.get("/api/v1/macros/summary?days=3", headers=auth_headers).json()
    assert summary["totals"]["sodium_mg"] == 400 and summary["sodium_unavailable_count"] == 1
    analytics = client.get("/api/v1/macros/analytics?days=3", headers=auth_headers).json()
    assert analytics["totals"]["sodium_mg"] == 400
    assert analytics["averages"]["sodium_mg"] == 200
    assert analytics["sodium_unavailable_count"] == 1
    empty, partial, complete = analytics["daily_totals"]
    assert empty["sodium_mg"] == 0 and empty["sodium_unavailable_count"] == 0
    assert partial["sodium_mg"] == 400 and partial["sodium_unavailable_count"] == 1
    assert complete["sodium_mg"] == 0 and complete["sodium_unavailable_count"] == 0
    export = client.get("/api/v1/macros/export?days=3", headers=auth_headers).json()
    assert export["analytics"]["sodium_unavailable_count"] == 1
    assert {row["entry_name"]: row["sodium_mg"] for row in export["entries"]} == {
        "Soup": 400,
        "Unknown meal": None,
        "Fruit": 0,
        "Skipped": 0,
    }
    account = client.get("/api/v1/auth/account/export", headers=auth_headers)
    assert account.status_code == 200
    assert any(row["sodium_mg"] == 400 for row in account.json()["macro_entries"])


def test_daily_sodium_limit_is_optional_premium_only_and_preserved_when_omitted(
    client: TestClient, auth_headers: dict[str, str], db_session: Session
) -> None:
    assert (
        client.put(
            "/api/v1/macros/targets", headers=auth_headers, json={"daily_sodium_mg": 1500}
        ).status_code
        == 402
    )
    premium(db_session)
    assert (
        client.get("/api/v1/macros/targets", headers=auth_headers).json()["daily_sodium_mg"] is None
    )
    saved = client.put(
        "/api/v1/macros/targets",
        headers=auth_headers,
        json={"daily_sodium_mg": 1500, "daily_calories": 2000},
    )
    assert saved.status_code == 200 and saved.json()["daily_sodium_mg"] == 1500
    old_edit = client.put(
        "/api/v1/macros/targets", headers=auth_headers, json={"goal": "Personal target"}
    )
    assert old_edit.json()["daily_sodium_mg"] == 1500 and old_edit.json()["daily_calories"] == 2000
    for value in [0, None]:
        assert (
            client.put(
                "/api/v1/macros/targets", headers=auth_headers, json={"daily_sodium_mg": value}
            ).json()["daily_sodium_mg"]
            == value
        )


@pytest.mark.parametrize("value", [-1, 100001, float("inf"), float("nan")])
@pytest.mark.parametrize(
    "schema,key",
    [
        (RecipeNutrition, "sodium_mg"),
        (MacroEntryUpdate, "sodium_mg"),
        (MealMacroConfirmationIn, "sodium_mg"),
        (MacroTargetIn, "daily_sodium_mg"),
    ],
)
def test_sodium_validation_rejects_invalid_values(
    schema: type[BaseModel], key: str, value: float
) -> None:
    with pytest.raises(ValueError):
        schema.model_validate({key: value})


def test_manual_calculator_sodium_and_pre_sodium_request_retries(
    client: TestClient, auth_headers: dict[str, str], db_session: Session
) -> None:
    premium(db_session)
    payload: dict[str, Any] = {
        "name": "Vegetable bowl",
        "meal_date": str(date.today()),
        "servings": 2,
        "destination": "recipe",
        "request_id": str(uuid4()),
        "items": [
            {
                "source": "manual",
                "name": "Vegetables",
                "portions": 3,
                "nutrition": {"calories": 100},
            }
        ],
    }
    saved = client.post("/api/v1/nutrition/calculations", headers=auth_headers, json=payload)
    assert saved.status_code == 200, saved.text
    assert saved.json()["totals"]["sodium_mg"] is None
    calculation = db_session.get(NutritionCalculation, saved.json()["id"])
    assert calculation
    legacy_json = CalculatorSave.model_validate(payload).model_dump_json(
        exclude={"items": {"__all__": {"nutrition": {"sodium_mg"}}}}
    )
    calculation.request_hash = hashlib.sha256(legacy_json.encode()).hexdigest()
    db_session.commit()
    retry = client.post("/api/v1/nutrition/calculations", headers=auth_headers, json=payload)
    assert retry.status_code == 200 and retry.json()["id"] == calculation.id
    retry_update = client.put(
        f"/api/v1/nutrition/calculations/{calculation.id}", headers=auth_headers, json=payload
    )
    assert retry_update.status_code == 200
    payload["items"][0]["nutrition"]["sodium_mg"] = 120
    assert (
        client.post(
            "/api/v1/nutrition/calculations", headers=auth_headers, json=payload
        ).status_code
        == 409
    )
    payload["request_id"] = str(uuid4())
    changed = client.put(
        f"/api/v1/nutrition/calculations/{calculation.id}", headers=auth_headers, json=payload
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["totals"]["sodium_mg"] == 360
    recipe = client.get(
        f"/api/v1/recipes/{changed.json()['recipe_id']}", headers=auth_headers
    ).json()
    assert recipe["nutrition"]["sodium_mg"] == 180


def test_offline_sodium_snapshots_and_legacy_unknown_survive_recipe_changes(
    client: TestClient, auth_headers: dict[str, str], db_session: Session
) -> None:
    premium(db_session)
    recipe = client.post(
        "/api/v1/recipes",
        headers=auth_headers,
        json={"name": "Saved soup", "nutrition": {"sodium_mg": 900}},
    ).json()
    for sodium in [None, 0, 250]:
        values = {
            "entry_name": "Offline meal",
            "recipe_id": recipe["id"],
            "meal_date": str(date.today()),
            "calories": None,
            "protein_g": None,
            "carbs_g": None,
            "fat_g": None,
            "fiber_g": None,
        }
        if sodium is not None:
            values["sodium_mg"] = sodium
        operation = {"operation_id": str(uuid4()), "kind": "macro_create", "values": values}
        response = client.post("/api/v1/offline/sync", headers=auth_headers, json=operation)
        assert response.status_code == 200, response.text
        row = db_session.get(MealMacroConfirmation, response.json()["result"]["id"])
        assert row and row.sodium_mg == sodium
        assert (
            client.post("/api/v1/offline/sync", headers=auth_headers, json=operation).json()
            == response.json()
        )
        receipt = db_session.scalar(
            select(OfflineReceipt).where(
                OfflineReceipt.user_id == row.user_id,
                OfflineReceipt.operation_id == operation["operation_id"],
            )
        )
        assert receipt is not None and "sodium_mg" not in str(receipt.result)
