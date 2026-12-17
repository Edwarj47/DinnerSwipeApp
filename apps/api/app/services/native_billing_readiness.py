"""Read-only operator checks; never activate products, purchases or subscriptions."""

from __future__ import annotations

import argparse
import json
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import HTTPException

from app.core.config import settings
from app.services import native_stores as stores


def configuration_report() -> dict[str, Any]:
    def missing(names: list[str], files: list[str]) -> list[str]:
        absent = [name.upper() for name in names if not getattr(settings, name)]
        for name in files:
            value = getattr(settings, name)
            try:
                present = bool(value) and Path(value).is_file()
            except OSError:
                present = False
            if not present:
                absent.append(name.upper())
        return absent

    try:
        stores.token_cipher()
        encryption_ready = True
    except HTTPException:
        encryption_ready = False
    google_missing = missing(
        [
            "native_google_product_id",
            "native_google_base_plan_id",
            "native_google_push_audience",
            "native_google_push_email",
        ],
        ["native_google_credentials_path"],
    )
    apple_missing = missing(
        [
            "native_apple_product_id",
            "native_apple_issuer_id",
            "native_apple_key_id",
            "native_apple_app_id",
        ],
        ["native_apple_private_key_path"],
    )
    if not settings.native_apple_root_certificates or not all(
        Path(value).is_file() for value in settings.native_apple_root_certificates
    ):
        apple_missing.append("NATIVE_APPLE_ROOT_CERTIFICATES")
    if not encryption_ready:
        google_missing.append("NATIVE_TOKEN_ENCRYPTION_KEY")
        apple_missing.append("NATIVE_TOKEN_ENCRYPTION_KEY")
    test_ready = bool(
        settings.native_allow_test_purchases and settings.native_billing_test_user_ids
    )
    return {
        "read_only": True,
        "device_acceptance_checked": False,
        "testing_only": settings.native_billing_testing_only,
        "test_accounts_configured": test_ready,
        "google": {
            "configuration_ready": not google_missing,
            "purchases_enabled": settings.native_google_enabled,
            "notifications_enabled": settings.native_google_notifications_enabled,
            "missing": google_missing,
        },
        "apple": {
            "configuration_ready": not apple_missing,
            "purchases_enabled": settings.native_apple_enabled,
            "default_environment": settings.native_apple_environment,
            "sandbox_enabled": settings.native_apple_sandbox_enabled,
            "missing": apple_missing,
        },
    }


def google_product_report(payload: dict[str, Any]) -> dict[str, Any]:
    if (
        payload.get("packageName") != stores.APP_ID
        or payload.get("productId") != settings.native_google_product_id
    ):
        return {"ready": False, "reason": "product_identity_mismatch"}
    plans = [
        p
        for p in payload.get("basePlans", [])
        if p.get("basePlanId") == settings.native_google_base_plan_id
    ]
    if len(plans) != 1:
        return {"ready": False, "reason": "base_plan_missing_or_ambiguous"}
    plan = plans[0]
    monthly = (
        plan.get("autoRenewingBasePlanType", {}).get("billingPeriodDuration") == "P1M"
        and not plan.get("installmentsBasePlanType")
        and not plan.get("prepaidBasePlanType")
    )
    us: dict[str, Any] = next(
        (r for r in plan.get("regionalConfigs", []) if r.get("regionCode") == "US"), {}
    )
    money = us.get("price", {})
    try:
        amount = Decimal(money.get("units", "0")) + Decimal(money.get("nanos", 0)) / 10**9
        price_matches = money.get("currencyCode") == "USD" and amount == (
            Decimal(settings.premium_monthly_price_cents) / 100
        )
    except (InvalidOperation, TypeError, ValueError):
        price_matches = False
    available = us.get("newSubscriberAvailability") is True
    active = plan.get("state") == "ACTIVE"
    return {
        "ready": active and monthly and available and price_matches,
        "state": plan.get("state", "unknown"),
        "monthly_auto_renewing": monthly,
        "us_available": available,
        "us_price_matches": price_matches,
    }


def check_google_product() -> dict[str, Any]:
    if not configuration_report()["google"]["configuration_ready"]:
        return {"ready": False, "reason": "configuration_incomplete"}
    try:
        # Product inspection deliberately works while purchase verification is disabled.
        response = httpx.get(
            f"{stores.GOOGLE_API}/{stores.APP_ID}/subscriptions/"
            f"{quote(settings.native_google_product_id, safe='')}",
            headers={"Authorization": f"Bearer {stores.google_access_token()}"},
            timeout=10,
        )
        if response.status_code != 200:
            return {
                "ready": False,
                "reason": "provider_read_failed",
                "status": response.status_code,
            }
        return google_product_report(response.json())
    except Exception:
        # Provider exceptions can include credentials, request headers or signed URLs.
        return {"ready": False, "reason": "provider_check_unavailable"}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--google-product", action="store_true", help="Read the configured Play product"
    )
    args = parser.parse_args()
    report = configuration_report()
    if args.google_product:
        report["google"]["product"] = check_google_product()
    print(json.dumps(report, indent=2))
    ready = report["google"]["configuration_ready"] and report["apple"]["configuration_ready"]
    if settings.native_billing_testing_only:
        ready = ready and report["test_accounts_configured"]
    if args.google_product:
        ready = ready and report["google"]["product"]["ready"]
    return 0 if ready else 2


if __name__ == "__main__":
    raise SystemExit(main())
