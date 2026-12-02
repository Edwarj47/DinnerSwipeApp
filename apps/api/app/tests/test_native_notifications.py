import base64
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from unittest.mock import Mock

import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select

from app.core.config import settings
from app.models.native_billing import NativeBillingNotification, NativePurchase
from app.services import native_billing as native
from app.services import native_stores as stores

ENDPOINT = "/api/v1/subscription/native/google/notifications"


@pytest.fixture
def notifications_only(monkeypatch: Any, tmp_path: Path) -> Mock:
    credential = tmp_path / "credential.json"
    credential.write_text("{}")
    monkeypatch.setattr(settings, "native_google_enabled", False)
    monkeypatch.setattr(settings, "native_google_notifications_enabled", True)
    monkeypatch.setattr(settings, "native_allow_test_purchases", False)
    monkeypatch.setattr(settings, "native_google_product_id", "premium")
    monkeypatch.setattr(settings, "native_google_base_plan_id", "monthly")
    monkeypatch.setattr(settings, "native_google_credentials_path", str(credential))
    monkeypatch.setattr(settings, "native_google_push_email", "push@test.invalid")
    monkeypatch.setattr(settings, "native_google_push_audience", "https://test.invalid/push")
    monkeypatch.setattr(
        settings,
        "native_token_encryption_key",
        settings.native_token_encryption_key.__class__(Fernet.generate_key().decode()),
    )
    claims = {
        "iss": "https://accounts.google.com",
        "email": settings.native_google_push_email,
        "email_verified": True,
        "exp": (datetime.now(UTC) + timedelta(minutes=5)).timestamp(),
    }
    verifier = Mock(return_value=claims)
    monkeypatch.setattr("google.oauth2.id_token.verify_oauth2_token", verifier)
    return verifier


def envelope(*, reference: str | None = None) -> dict[str, Any]:
    payload: dict[str, Any] = {"packageName": stores.APP_ID}
    if reference:
        payload["subscriptionNotification"] = {"purchaseToken": reference}
    else:
        payload["testNotification"] = {"version": "1.0"}
    return {
        "message": {
            "messageId": "test-delivery",
            "data": base64.b64encode(json.dumps(payload).encode()).decode(),
        }
    }


def test_notification_only_mode_accepts_authenticated_tests_without_enabling_purchases(
    notifications_only: Mock, client: Any, auth_headers: Any, db_session: Any
) -> None:
    headers = {"Authorization": "Bearer fixture"}
    assert client.post(ENDPOINT, headers=headers, json=envelope()).json() == {"status": "received"}
    assert client.post(ENDPOINT, headers=headers, json=envelope()).json() == {"status": "duplicate"}
    event = db_session.scalar(select(NativeBillingNotification))
    assert event.status == "done" and event.reference_encrypted is None
    assert db_session.query(NativeBillingNotification).count() == 1
    token, request, audience = notifications_only.call_args.args
    assert token == "fixture" and isinstance(request, stores.BoundedGoogleRequest)
    assert audience == settings.native_google_push_audience
    assert (
        client.get("/api/v1/subscription/native/context", headers=auth_headers).json()["google"][
            "enabled"
        ]
        is False
    )
    response = client.post(
        "/api/v1/subscription/native/verify",
        headers=auth_headers,
        json={"provider": "google", "reference": "unverified-token"},
    )
    assert response.status_code == 503
    assert db_session.query(NativePurchase).count() == 0


@pytest.mark.parametrize(
    "field,value",
    [
        ("native_google_notifications_enabled", False),
        ("native_google_push_email", ""),
        ("native_google_push_audience", ""),
        ("native_google_credentials_path", "/missing-credential.json"),
    ],
)
def test_notification_mode_fails_closed_when_disabled_or_incomplete(
    notifications_only: Mock, client: Any, monkeypatch: Any, field: str, value: Any
) -> None:
    monkeypatch.setattr(settings, field, value)
    assert (
        client.post(
            ENDPOINT, headers={"Authorization": "Bearer fixture"}, json=envelope()
        ).status_code
        == 503
    )
    notifications_only.assert_not_called()


def test_notification_only_mode_still_requires_verified_google_identity(
    notifications_only: Mock, client: Any, db_session: Any
) -> None:
    assert client.post(ENDPOINT, json=envelope()).status_code == 401
    notifications_only.return_value["email"] = "different@test.invalid"
    assert (
        client.post(
            ENDPOINT, headers={"Authorization": "Bearer fixture"}, json=envelope()
        ).status_code
        == 401
    )
    assert db_session.query(NativeBillingNotification).count() == 0


def test_reference_events_wait_without_verification_or_premium_grants(
    notifications_only: Mock, client: Any, db_session: Any, monkeypatch: Any
) -> None:
    provider = Mock(side_effect=AssertionError("Unexpected purchase-verification request"))
    monkeypatch.setattr(stores, "google_access_token", provider)
    assert (
        client.post(
            ENDPOINT,
            headers={"Authorization": "Bearer fixture"},
            json=envelope(reference="pending-reference"),
        ).status_code
        == 200
    )
    event = db_session.scalar(select(NativeBillingNotification))
    assert event.reference_encrypted != "pending-reference"
    native.process_native_billing(db_session)
    db_session.refresh(event)
    assert event.status == "pending" and event.attempts == 1
    assert db_session.query(NativePurchase).count() == 0
    assert not stores.configured("google")
    provider.assert_not_called()
