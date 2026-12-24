from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select

from app.api.deps import CurrentUser, DbDep
from app.models.entities import UserProfile
from app.schemas.common import (
    OnboardingUpdate,
    ProfileIdentityUpdate,
    ProfileUpdate,
    WeeklyPlanningUpdate,
)
from app.services.account_preferences import (
    DEFAULT_GROUP_KEY,
    DISPLAY_NAME_KEY,
    STARTER_RECIPES_KEY,
    display_name,
)
from app.services.discovery import DISCOVER_KEY
from app.services.discovery import preferences as discover_preferences
from app.services.planning import (
    CURSOR_KEY,
    PREPLANNED_KEY,
    SETTINGS_KEY,
    planning_settings,
    update_planning_settings,
)
from app.services.recipes import COMPLETED_FEEDBACK_KEY, IGNORED_FEEDBACK_KEY

router = APIRouter(prefix="/profile", tags=["profile"])

APPEARANCE_KEY = "appearance_preferences"
AccentColor = Literal["black", "red", "blue", "green", "teal", "purple", "orange"]


class AppearanceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    accent: AccentColor


def appearance_preferences(profile: UserProfile) -> dict[str, str]:
    stored = (profile.notification_preferences or {}).get(APPEARANCE_KEY)
    accent = stored.get("accent") if isinstance(stored, dict) else None
    return {
        "accent": accent
        if accent in ("black", "red", "blue", "green", "teal", "purple", "orange")
        else "black"
    }


@router.get("")
def get_profile(current_user: CurrentUser) -> dict[str, object]:
    profile = current_user.profile
    return {
        "email": current_user.email,
        "display_name": display_name(current_user),
        "household_size": profile.household_size,
        "weekly_meal_target": profile.weekly_meal_target,
        "max_cook_minutes": profile.max_cook_minutes,
        "difficulty_preference": profile.difficulty_preference,
        "dietary_preferences": profile.dietary_preferences,
        "allergens": profile.allergens,
        "disliked_ingredients": profile.disliked_ingredients,
        "favorite_proteins": profile.favorite_proteins,
        "budget_preference": profile.budget_preference,
        "walmart_zip": profile.walmart_zip,
        "preferred_grocery_retailer": profile.preferred_grocery_retailer,
        "notification_preferences": profile.notification_preferences,
        "discover_preferences": discover_preferences(current_user),
        "experience_preferences": (profile.notification_preferences or {}).get(
            "experience_preferences", {"mode": "nutrition", "weight_unit": "kg"}
        ),
        "appearance_preferences": appearance_preferences(profile),
        "weekly_planning": planning_settings(current_user),
        "onboarding_completed_at": profile.onboarding_completed_at,
        "tutorial_completed_at": profile.tutorial_completed_at,
        "tutorial_dismissed_at": profile.tutorial_dismissed_at,
        "tutorial_version_seen": profile.tutorial_version_seen,
    }


@router.put("")
def update_profile(
    payload: ProfileUpdate, db: DbDep, current_user: CurrentUser
) -> dict[str, object]:
    profile = db.scalar(
        select(UserProfile)
        .where(UserProfile.user_id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    assert profile is not None
    for key, value in payload.model_dump().items():
        if key == "notification_preferences":
            value = dict(value)
            for protected in (
                IGNORED_FEEDBACK_KEY,
                COMPLETED_FEEDBACK_KEY,
                SETTINGS_KEY,
                CURSOR_KEY,
                PREPLANNED_KEY,
                DEFAULT_GROUP_KEY,
                "workout_group_id",
                "grocery_organization",
                DISPLAY_NAME_KEY,
                DISCOVER_KEY,
                "experience_preferences",
                APPEARANCE_KEY,
                STARTER_RECIPES_KEY,
            ):
                stored = (profile.notification_preferences or {}).get(protected)
                if stored is not None:
                    value[protected] = stored
                else:
                    value.pop(protected, None)
        setattr(profile, key, value)
    db.commit()
    return get_profile(current_user)


@router.patch("/appearance")
def update_appearance(
    payload: AppearanceUpdate, db: DbDep, current_user: CurrentUser
) -> dict[str, object]:
    profile = db.scalar(
        select(UserProfile)
        .where(UserProfile.user_id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    assert profile is not None
    profile.notification_preferences = {
        **(profile.notification_preferences or {}),
        APPEARANCE_KEY: payload.model_dump(),
    }
    db.commit()
    return get_profile(current_user)


class DiscoverUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    categories: list[
        Literal["breakfast", "lunch", "dinner", "snack", "beverage", "dessert", "sauce", "other"]
    ] = Field(max_length=8)

    @field_validator("categories")
    @classmethod
    def unique_categories(cls, value: list[str]) -> list[str]:
        if len(set(value)) != len(value):
            raise ValueError("Choose each category only once.")
        return value


class ExperienceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["nutrition", "workouts"]
    weight_unit: Literal["kg", "lb"]


@router.patch("/experience")
def update_experience(
    payload: ExperienceUpdate, db: DbDep, current_user: CurrentUser
) -> dict[str, object]:
    profile = db.scalar(
        select(UserProfile)
        .where(UserProfile.user_id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    assert profile is not None
    profile.notification_preferences = {
        **(profile.notification_preferences or {}),
        "experience_preferences": payload.model_dump(),
    }
    db.commit()
    return get_profile(current_user)


@router.patch("/discover")
def update_discover(
    payload: DiscoverUpdate, db: DbDep, current_user: CurrentUser
) -> dict[str, object]:
    profile = db.scalar(
        select(UserProfile)
        .where(UserProfile.user_id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    assert profile is not None
    profile.notification_preferences = {
        **(profile.notification_preferences or {}),
        DISCOVER_KEY: payload.model_dump(),
    }
    db.commit()
    return get_profile(current_user)


@router.patch("/identity")
def update_identity(
    payload: ProfileIdentityUpdate, db: DbDep, current_user: CurrentUser
) -> dict[str, object]:
    profile = db.scalar(
        select(UserProfile)
        .where(UserProfile.user_id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    assert profile is not None
    profile.notification_preferences = {
        **(profile.notification_preferences or {}),
        DISPLAY_NAME_KEY: payload.display_name.strip(),
    }
    db.commit()
    return get_profile(current_user)


@router.patch("/planning")
def update_planning(
    payload: WeeklyPlanningUpdate, db: DbDep, current_user: CurrentUser
) -> dict[str, object]:
    update_planning_settings(db, current_user, payload.model_dump())
    return get_profile(current_user)


@router.patch("/onboarding")
def update_onboarding(
    payload: OnboardingUpdate, db: DbDep, current_user: CurrentUser
) -> dict[str, object]:
    now = datetime.utcnow()
    profile = current_user.profile
    if payload.action == "complete_onboarding":
        profile.onboarding_completed_at = now
        profile.tutorial_version_seen = payload.tutorial_version
    elif payload.action == "complete_tutorial":
        profile.tutorial_completed_at = now
        profile.tutorial_dismissed_at = None
        profile.tutorial_version_seen = payload.tutorial_version
    elif payload.action == "dismiss_tutorial":
        profile.tutorial_dismissed_at = now
        profile.tutorial_version_seen = payload.tutorial_version
    db.commit()
    return get_profile(current_user)
