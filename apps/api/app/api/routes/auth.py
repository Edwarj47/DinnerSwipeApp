# ruff: noqa: E501

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.responses import HTMLResponse
from sqlalchemy import select

from app.api.deps import CurrentUser, DbDep, LogoutUser
from app.core.config import settings
from app.core.rate_limit import check_auth_rate_limit
from app.core.security import (
    create_access_token,
    hash_password,
    verify_password,
)
from app.models.entities import (
    AuditEvent,
    ComplimentaryPremiumAccess,
    GroceryList,
    GroceryListItem,
    Household,
    HouseholdMember,
    IngestionJob,
    MealMacroConfirmation,
    MealSwipe,
    OfflineReceipt,
    Recipe,
    UrlIngestionCandidate,
    User,
    UserProfile,
    WeeklyPlan,
    WeeklyPlanSlot,
)
from app.schemas.common import (
    AccountDeletionRequest,
    AccountErasureConfirm,
    AuthStatus,
    ChangePasswordRequest,
    LoginRequest,
    LogoutRequest,
    PasswordResetConfirm,
    PasswordResetRequest,
    RefreshRequest,
    RegisterRequest,
    TokenPair,
    VerifyEmailRequest,
)
from app.services.account_preferences import STARTER_RECIPES_KEY
from app.services.auth_tokens import (
    invalidate_user_sessions,
    issue_refresh_token,
    revoke_browser_refresh_token,
    revoke_refresh_token,
    rotate_refresh_token,
)
from app.services.email_auth import (
    create_email_verification,
    create_password_reset,
    reset_password,
    verify_email_token,
)
from app.services.groups import restore_default_household
from app.services.web_sessions import (
    REFRESH_COOKIE,
    clear_session_cookies,
    cookie_mode,
    session_response,
    verify_csrf,
    verify_web_origin,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=TokenPair)
def register(
    payload: RegisterRequest, request: Request, response: Response, db: DbDep
) -> TokenPair:
    if cookie_mode(request):
        verify_web_origin(request)
    email = payload.email.lower()
    check_auth_rate_limit(request, "register", email, subject_limit=4)
    if not payload.terms_accepted or not payload.privacy_accepted:
        raise HTTPException(
            status_code=422,
            detail="Privacy Policy and Terms of Service must be accepted before registration",
        )
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status_code=409, detail="Email is already registered")
    accepted_at = datetime.now(UTC).replace(tzinfo=None)
    user = User(
        email=email,
        password_hash=hash_password(payload.password),
        terms_accepted_at=accepted_at,
        privacy_accepted_at=accepted_at,
        legal_acceptance_version=payload.legal_document_version,
    )
    household = Household(name="My kitchen", is_personal=True)
    db.add_all([user, household])
    db.flush()
    if settings.complimentary_premium_enabled:
        from app.services.welcome_access import WELCOME_OFFER

        db.add(ComplimentaryPremiumAccess(user_id=user.id, offer_key=WELCOME_OFFER))
    db.add(HouseholdMember(household_id=household.id, user_id=user.id, role="owner"))
    db.add(UserProfile(
        user_id=user.id, household_id=household.id,
        notification_preferences={STARTER_RECIPES_KEY: False},
    ))
    db.add(
        AuditEvent(
            user_id=user.id,
            event_type="legal_documents_accepted",
            entity_type="user",
            entity_id=user.id,
            payload={
                "privacy_accepted": payload.privacy_accepted,
                "terms_accepted": payload.terms_accepted,
                "legal_document_version": payload.legal_document_version,
                "accepted_at": accepted_at.isoformat(),
            },
        )
    )
    db.commit()
    db.refresh(user)
    create_email_verification(db, user)
    refresh_token = issue_refresh_token(db, user, request)
    db.commit()
    return session_response(
        TokenPair(
            access_token=create_access_token(user.id, user.session_version),
            refresh_token=refresh_token,
        ),
        request,
        response,
    )


@router.post("/login", response_model=TokenPair)
def login(payload: LoginRequest, request: Request, response: Response, db: DbDep) -> TokenPair:
    if cookie_mode(request):
        verify_web_origin(request)
    check_auth_rate_limit(request, "login", str(payload.email), subject_limit=8)
    user = db.scalar(
        select(User)
        .where(User.email == payload.email.lower())
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not user or not user.is_active or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password"
        )
    restore_default_household(db, user)
    refresh_token = issue_refresh_token(db, user, request)
    db.commit()
    return session_response(
        TokenPair(
            access_token=create_access_token(user.id, user.session_version),
            refresh_token=refresh_token,
        ),
        request,
        response,
    )


@router.post("/refresh", response_model=TokenPair)
def refresh(payload: RefreshRequest, request: Request, response: Response, db: DbDep) -> TokenPair:
    if cookie_mode(request):
        verify_web_origin(request)
        if request.cookies.get(REFRESH_COOKIE):
            verify_csrf(request)
    raw_token = (
        request.cookies.get(REFRESH_COOKIE) if cookie_mode(request) else payload.refresh_token
    )
    # One-time migration of an existing browser session into HttpOnly cookies.
    raw_token = raw_token or payload.refresh_token
    if not raw_token:
        raise HTTPException(401, "Invalid refresh token")
    rotated = rotate_refresh_token(db, raw_token, request)
    if rotated:
        user, refresh_token = rotated
        db.commit()
        return session_response(
            TokenPair(
                access_token=create_access_token(user.id, user.session_version),
                refresh_token=refresh_token,
            ),
            request,
            response,
        )
    db.commit()
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")


@router.post("/logout")
def logout(
    current_user: LogoutUser,
    db: DbDep,
    request: Request,
    response: Response,
    payload: LogoutRequest | None = None,
) -> dict[str, str]:
    if cookie_mode(request):
        verify_csrf(request)
    raw_token = (
        request.cookies.get(REFRESH_COOKIE)
        if cookie_mode(request)
        else (payload.refresh_token if payload else None)
    )
    if raw_token:
        if cookie_mode(request):
            revoke_browser_refresh_token(db, raw_token)
        elif current_user:
            revoke_refresh_token(db, raw_token, current_user)
        db.commit()
    if cookie_mode(request):
        clear_session_cookies(response)
    return {"status": "ok"}


@router.get("/status", response_model=AuthStatus)
def status_route(current_user: CurrentUser, response: Response) -> AuthStatus:
    from app.services.content_automation_access import enabled_for

    response.headers["Cache-Control"] = "no-store"
    return AuthStatus(
        user_id=current_user.id,
        email=current_user.email,
        email_verified=current_user.email_verified,
        smtp_configured=settings.smtp_configured,
        content_automation_enabled=current_user.email_verified and enabled_for(current_user.id),
    )


@router.post("/resend-verification")
def resend_verification(request: Request, current_user: CurrentUser, db: DbDep) -> dict[str, object]:
    if current_user.email_verified:
        return {"status": "already_verified", "sent": False}
    check_auth_rate_limit(request, "resend_verification", current_user.id,
                          subject_limit=3, window_seconds=300)
    sent = create_email_verification(db, current_user)
    return {"status": "sent" if sent else "delivery_failed", "sent": sent}


@router.post("/verify-email")
def verify_email(payload: VerifyEmailRequest, db: DbDep) -> dict[str, str]:
    verify_email_token(db, payload.token)
    return {"status": "verified"}


@router.get("/verify-email", response_class=HTMLResponse)
def verify_email_link(token: str, db: DbDep) -> str:
    try:
        verify_email_token(db, token)
        title = "Email verified"
        message = (
            "Your Dinner Swipe email is verified. You can close this page and return to the app."
        )
        color = "#2f7d59"
    except HTTPException as exc:
        title = "Verification failed"
        message = str(exc.detail)
        color = "#b3261e"
    return f"""<!doctype html>
<html><body style="margin:0;background:#fff6f3;font-family:Arial,Helvetica,sans-serif;color:#24211f;">
<main style="max-width:520px;margin:48px auto;background:#fff;border:1px solid #eaded2;border-radius:12px;padding:28px;text-align:center;">
<div style="width:64px;height:64px;border-radius:999px;background:#fff;border:4px solid #ffd9d6;display:flex;align-items:center;justify-content:center;font-family:Georgia,serif;font-style:italic;font-weight:900;color:#d71920;font-size:25px;margin:0 auto 18px;">DS</div>
<h1 style="color:{color};margin:0 0 10px;">{title}</h1>
<p style="line-height:24px;color:#756f68;">{message}</p>
</main></body></html>"""


@router.post("/password-reset/request")
def password_reset_request(
    payload: PasswordResetRequest, request: Request, db: DbDep
) -> dict[str, str]:
    check_auth_rate_limit(request, "password_reset", str(payload.email), subject_limit=4)
    create_password_reset(db, str(payload.email))
    return {"status": "if_account_exists_email_sent"}


@router.post("/password-reset/confirm")
def password_reset_confirm(payload: PasswordResetConfirm, db: DbDep) -> dict[str, str]:
    reset_password(db, payload.token, payload.password)
    return {"status": "password_reset"}


@router.post("/password/change")
def change_password(
    payload: ChangePasswordRequest, db: DbDep, current_user: CurrentUser
) -> dict[str, str]:
    current_user = db.scalars(
        select(User)
        .where(User.id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one()
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Current password is incorrect"
        )
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=400, detail="New password must be different")
    current_user.password_hash = hash_password(payload.new_password)
    invalidate_user_sessions(db, current_user)
    db.add(
        AuditEvent(
            user_id=current_user.id,
            event_type="password_changed",
            entity_type="user",
            entity_id=current_user.id,
            payload={"source": "account_settings"},
        )
    )
    db.commit()
    return {"status": "password_changed"}


def _audit_event_for_account_export(event: AuditEvent) -> dict[str, object]:
    descriptions = {
        "legal_documents_accepted": "Privacy Policy and Terms were accepted.",
        "password_changed": "The account password was changed.",
        "account_deletion_requested": "Account deletion was requested for manual review.",
        "refresh_token_reuse_detected": "A saved session token was rejected and sessions were revoked for security.",
    }
    payload = event.payload or {}
    details: dict[str, object] = {}
    if event.event_type == "legal_documents_accepted":
        for key in (
            "privacy_accepted",
            "terms_accepted",
            "legal_document_version",
            "accepted_at",
        ):
            if key in payload:
                details[key] = payload[key]
    elif event.event_type == "account_deletion_requested":
        details["status"] = payload.get("status", "pending_manual_review")
    elif event.event_type == "refresh_token_reuse_detected":
        details["action"] = "saved_sessions_revoked"
    elif event.event_type == "password_changed":
        details["source"] = "account_settings"

    return {
        "event_type": event.event_type,
        "description": descriptions.get(event.event_type, "Account activity was recorded."),
        "created_at": event.created_at.isoformat(),
        "details": details,
    }


@router.get("/account/export")
def export_account(db: DbDep, current_user: CurrentUser, response: Response) -> dict[str, object]:
    from app.schemas.content_automation import SourcesOverview
    from app.services.content_automation import account_export as export_content_automation
    from app.services.content_discovery import overview as source_discovery_overview
    from app.services.workouts import account_export as export_workouts

    response.headers["Cache-Control"] = "no-store"
    profile = current_user.profile
    household = (
        db.get(Household, profile.household_id) if profile and profile.household_id else None
    )
    household_members = []
    current_user_role = None
    if household:
        rows = db.scalars(
            select(HouseholdMember).where(HouseholdMember.household_id == household.id)
        ).all()
        for member in rows:
            is_current_user = member.user_id == current_user.id
            if is_current_user:
                current_user_role = member.role
            household_members.append(
                {
                    "email": current_user.email if is_current_user else None,
                    "role": member.role,
                    "is_current_user": is_current_user,
                    "joined_at": member.created_at.isoformat(),
                }
            )
    recipes = db.scalars(select(Recipe).where(Recipe.owner_user_id == current_user.id)).all()
    weekly_plans = db.scalars(select(WeeklyPlan).where(WeeklyPlan.user_id == current_user.id)).all()
    grocery_lists = db.scalars(
        select(GroceryList).where(GroceryList.user_id == current_user.id)
    ).all()
    candidates = db.scalars(
        select(UrlIngestionCandidate).where(UrlIngestionCandidate.user_id == current_user.id)
    ).all()
    macro_entries = db.scalars(
        select(MealMacroConfirmation)
        .where(MealMacroConfirmation.user_id == current_user.id)
        .order_by(MealMacroConfirmation.meal_date.desc(), MealMacroConfirmation.created_at.desc())
    ).all()
    audit_events = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.user_id == current_user.id)
        .order_by(AuditEvent.created_at)
    ).all()
    return {
        "exported_at": datetime.now(UTC).isoformat(),
        "ai_recipe_activity": [
            {
                "created_at": job.created_at.isoformat(),
                "status": job.status,
                "draft": job.progress.get("draft"),
                "recipe_id": job.progress.get("recipe_id"),
            }
            for job in db.scalars(
                select(IngestionJob)
                .where(
                    IngestionJob.user_id == current_user.id, IngestionJob.job_type == "ai_recipe"
                )
                .order_by(IngestionJob.created_at)
            ).all()
        ],
        "export_format_version": "2026-08-09",
        "export_scope": "Authenticated account export. Password hashes, tokens, token identifiers, provider keys, and other household members' private identifiers are excluded.",
        "account": {
            "id": current_user.id,
            "email": current_user.email,
            "email_verified": current_user.email_verified,
            "terms_accepted_at": current_user.terms_accepted_at.isoformat()
            if current_user.terms_accepted_at
            else None,
            "privacy_accepted_at": current_user.privacy_accepted_at.isoformat()
            if current_user.privacy_accepted_at
            else None,
            "legal_acceptance_version": current_user.legal_acceptance_version,
            "created_at": current_user.created_at.isoformat(),
        },
        "profile": {
            "household_size": profile.household_size if profile else None,
            "weekly_meal_target": profile.weekly_meal_target if profile else None,
            "max_cook_minutes": profile.max_cook_minutes if profile else None,
            "difficulty_preference": profile.difficulty_preference if profile else None,
            "dietary_preferences": profile.dietary_preferences if profile else [],
            "allergens": profile.allergens if profile else [],
            "disliked_ingredients": profile.disliked_ingredients if profile else [],
            "favorite_proteins": profile.favorite_proteins if profile else [],
            "budget_preference": profile.budget_preference if profile else None,
            "walmart_zip": profile.walmart_zip if profile else None,
            "preferred_grocery_retailer": profile.preferred_grocery_retailer
            if profile
            else "walmart",
            "notification_preferences": profile.notification_preferences if profile else {},
        },
        "household": {
            "id": household.id,
            "name": household.name,
            "current_user_role": current_user_role,
            "member_count": len(household_members),
            "members": household_members,
        }
        if household
        else None,
        "recipes": [
            {
                "id": recipe.id,
                "name": recipe.name,
                "source_type": recipe.source_type,
                "source_url": recipe.source_url,
                "validation_status": recipe.validation_status,
                "created_at": recipe.created_at.isoformat(),
            }
            for recipe in recipes
        ],
        "weekly_plans": [
            {
                "id": plan.id,
                "week_start": plan.week_start.isoformat(),
                "meal_target": plan.meal_target,
                "slots": [
                    {
                        "slot_date": slot.slot_date.isoformat() if slot.slot_date else None,
                        "slot_type": slot.slot_type,
                        "recipe_id": slot.recipe_id,
                        "servings": slot.servings,
                        "is_locked": slot.is_locked,
                    }
                    for slot in db.scalars(
                        select(WeeklyPlanSlot).where(WeeklyPlanSlot.weekly_plan_id == plan.id)
                    ).all()
                ],
            }
            for plan in weekly_plans
        ],
        "grocery_lists": [
            {
                "id": grocery.id,
                "weekly_plan_id": grocery.weekly_plan_id,
                "items": [
                    {
                        "display_name": item.display_name,
                        "quantity": item.quantity,
                        "unit": item.unit,
                        "category": item.category,
                        "is_checked": item.is_checked,
                        "notes": item.notes,
                    }
                    for item in db.scalars(
                        select(GroceryListItem).where(GroceryListItem.grocery_list_id == grocery.id)
                    ).all()
                ],
            }
            for grocery in grocery_lists
        ],
        "url_ingestion_candidates": [
            {
                "id": candidate.id,
                "source_url": candidate.source_url,
                "status": candidate.status,
                "validation_warnings": candidate.validation_warnings,
                "approved_recipe_id": candidate.approved_recipe_id,
                "created_at": candidate.created_at.isoformat(),
            }
            for candidate in candidates
        ],
        "macro_entries": [
            {
                "id": entry.id,
                "entry_name": entry.entry_name,
                "meal_label": entry.meal_label,
                "meal_date": entry.meal_date.isoformat(),
                "status": entry.status,
                "servings_consumed": entry.servings_consumed,
                "recipe_id": entry.recipe_id,
                "weekly_plan_slot_id": entry.weekly_plan_slot_id,
                "calories": entry.calories,
                "protein_g": entry.protein_g,
                "carbs_g": entry.carbs_g,
                "fat_g": entry.fat_g,
                "fiber_g": entry.fiber_g,
                "sodium_mg": entry.sodium_mg,
                "macro_source": entry.macro_source,
                "notes": entry.notes,
                "created_at": entry.created_at.isoformat(),
            }
            for entry in macro_entries
        ],
        "meal_choices": [
            {
                "recipe_id": choice.recipe_id,
                "action": choice.action,
                "selected_at": choice.created_at.isoformat(),
                "undone_at": choice.undone_at.isoformat() if choice.undone_at else None,
            }
            for choice in db.scalars(
                select(MealSwipe)
                .where(MealSwipe.user_id == current_user.id)
                .order_by(MealSwipe.created_at)
            ).all()
        ],
        "offline_sync_receipts": [
            {
                "operation_id": receipt.operation_id,
                "result": receipt.result,
                "created_at": receipt.created_at.isoformat(),
            }
            for receipt in db.scalars(
                select(OfflineReceipt)
                .where(OfflineReceipt.user_id == current_user.id)
                .order_by(OfflineReceipt.created_at)
            ).all()
        ],
        "account_activity": [_audit_event_for_account_export(event) for event in audit_events],
        "workouts": export_workouts(db, current_user),
        "content_automation": export_content_automation(db, current_user),
        "source_discovery": SourcesOverview.model_validate(
            source_discovery_overview(db, current_user)
        ).model_dump(mode="json"),
    }


@router.post("/account/delete-request")
def request_account_deletion(
    payload: AccountDeletionRequest,
    request: Request,
    response: Response,
    db: DbDep,
    current_user: CurrentUser,
) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    check_auth_rate_limit(
        request, "account_deletion", current_user.id, subject_limit=5, ip_limit=30
    )
    # Serialize retries and re-read credentials changed since authentication.
    db.refresh(current_user, with_for_update=True)
    if not current_user.is_active:
        raise HTTPException(401, "Invalid token")
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Current password is incorrect"
        )
    if _pending_deletion_request(db, current_user.id) is not None:
        db.commit()
        return {"status": "deletion_requested"}
    db.add(
        AuditEvent(
            user_id=current_user.id,
            event_type="account_deletion_requested",
            entity_type="user",
            entity_id=current_user.id,
            payload={"confirmation": payload.confirmation, "status": "pending_manual_review"},
        )
    )
    db.commit()
    return {"status": "deletion_requested"}


def _pending_deletion_request(db: DbDep, user_id: str) -> AuditEvent | None:
    return db.scalar(
        select(AuditEvent)
        .where(
            AuditEvent.user_id == user_id,
            AuditEvent.event_type == "account_deletion_requested",
            AuditEvent.payload["status"].as_string() == "pending_manual_review",
        )
        .order_by(AuditEvent.created_at, AuditEvent.id)
        .limit(1)
    )


@router.get("/account/deletion-request")
def account_deletion_status(
    db: DbDep, current_user: CurrentUser, response: Response
) -> dict[str, str | None]:
    response.headers["Cache-Control"] = "no-store"
    pending = _pending_deletion_request(db, current_user.id)
    return {
        "status": "pending_manual_review" if pending else "not_requested",
        "requested_at": pending.created_at.isoformat() + "Z" if pending else None,
    }


@router.get("/account/deletion")
def erasure_preflight(
    db: DbDep, current_user: CurrentUser, response: Response
) -> dict[str, object]:
    from app.services.account_erasure import deletion_preflight

    response.headers["Cache-Control"] = "no-store"
    return deletion_preflight(db, current_user)


@router.post("/account/erase")
def erase_account(
    payload: AccountErasureConfirm,
    request: Request,
    response: Response,
    db: DbDep,
    current_user: CurrentUser,
) -> dict[str, object]:
    from app.services.account_erasure import confirm_erasure

    response.headers["Cache-Control"] = "no-store"
    check_auth_rate_limit(request, "account_erasure", current_user.id, subject_limit=5, ip_limit=30)
    return confirm_erasure(db, current_user, payload.current_password, payload.billing_acknowledged)
