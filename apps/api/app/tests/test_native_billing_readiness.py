from copy import deepcopy
from pathlib import Path
from typing import Any
from unittest.mock import Mock

import pytest
from cryptography.fernet import Fernet

from app.core.config import settings
from app.services import native_billing_readiness as checks
from app.services import native_stores as stores


@pytest.fixture
def configured_google(monkeypatch: Any, tmp_path: Path) -> None:
    credential = tmp_path / "private-credential-do-not-print.json"
    credential.write_text("{}")
    for name, value in {
        "native_google_enabled": False,
        "native_google_product_id": "premium",
        "native_google_base_plan_id": "monthly",
        "native_google_credentials_path": str(credential),
        "native_google_push_audience": "https://test.invalid/push",
        "native_google_push_email": "push@test.invalid",
        "native_token_encryption_key": settings.native_token_encryption_key.__class__(
            Fernet.generate_key().decode()
        ),
    }.items():
        monkeypatch.setattr(settings, name, value)


@pytest.fixture
def product(configured_google: None) -> dict[str, Any]:
    return {
        "packageName": stores.APP_ID,
        "productId": "premium",
        "basePlans": [
            {
                "basePlanId": "monthly",
                "state": "ACTIVE",
                "autoRenewingBasePlanType": {"billingPeriodDuration": "P1M"},
                "regionalConfigs": [
                    {
                        "regionCode": "US",
                        "newSubscriberAvailability": True,
                        "price": {"currencyCode": "USD", "units": "9", "nanos": 990000000},
                    }
                ],
            }
        ],
    }


def test_readiness_is_sanitized_and_does_not_claim_purchase_acceptance(
    configured_google: None,
) -> None:
    report = checks.configuration_report()
    assert report["read_only"] and not report["device_acceptance_checked"]
    assert report["google"]["configuration_ready"]
    assert not report["google"]["purchases_enabled"]
    assert not report["apple"]["configuration_ready"]
    assert "NATIVE_APPLE_PRODUCT_ID" in report["apple"]["missing"]
    assert "private-credential-do-not-print" not in str(report)
    assert settings.native_token_encryption_key.get_secret_value() not in str(report)


@pytest.mark.parametrize("state", ["DRAFT", "INACTIVE", None])
def test_saved_or_inactive_plan_is_not_ready(product: dict[str, Any], state: str | None) -> None:
    product["basePlans"][0]["state"] = state
    result = checks.google_product_report(product)
    assert not result["ready"] and result["monthly_auto_renewing"]


def test_active_monthly_product_checks_identity_availability_and_exact_price(
    product: dict[str, Any],
) -> None:
    assert checks.google_product_report(product)["ready"]
    edits: list[dict[str, Any]] = [
        {"packageName": "other.app"},
        {"productId": "wrong"},
        {"basePlans": []},
    ]
    for changes in edits:
        assert not checks.google_product_report({**product, **changes})["ready"]
    for field, value in [
        ("autoRenewingBasePlanType", {"billingPeriodDuration": "P1Y"}),
        ("installmentsBasePlanType", {"billingPeriodDuration": "P1M"}),
        ("prepaidBasePlanType", {"billingPeriodDuration": "P1M"}),
    ]:
        changed = deepcopy(product)
        changed["basePlans"][0][field] = value
        assert not checks.google_product_report(changed)["ready"]
    for price in [
        {"currencyCode": "EUR", "units": "9", "nanos": 990000000},
        {"currencyCode": "USD", "units": "10"},
        {"units": "not-a-price"},
    ]:
        changed = deepcopy(product)
        changed["basePlans"][0]["regionalConfigs"][0]["price"] = price
        assert not checks.google_product_report(changed)["ready"]
    product["basePlans"][0]["regionalConfigs"][0]["newSubscriberAvailability"] = False
    assert not checks.google_product_report(product)["ready"]


def test_product_check_only_reads_and_never_enables_purchases(
    product: dict[str, Any],
    monkeypatch: Any,
) -> None:
    get = Mock(return_value=Mock(status_code=200, json=lambda: product))
    monkeypatch.setattr(stores, "google_access_token", lambda: "fixture-private-token")
    monkeypatch.setattr("app.services.native_billing_readiness.httpx.get", get)
    assert checks.check_google_product()["ready"]
    assert get.call_args.args == (f"{stores.GOOGLE_API}/{stores.APP_ID}/subscriptions/premium",)
    assert not settings.native_google_enabled
    for status in [401, 403, 404, 429, 500]:
        get.return_value.status_code = status
        assert checks.check_google_product() == {
            "ready": False,
            "reason": "provider_read_failed",
            "status": status,
        }
    get.side_effect = ValueError("fixture-private-token must not reach logs")
    assert checks.check_google_product() == {"ready": False, "reason": "provider_check_unavailable"}
