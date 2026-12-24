from __future__ import annotations

from datetime import timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import Select, case, false, func, or_, select
from sqlalchemy.orm import Session

from app.models.entities import (
    Household,
    HouseholdMember,
    MealProposal,
    MealProposalMember,
    MealSwipe,
    Recipe,
    User,
    WeeklyPlan,
    WeeklyPlanSlot,
)
from app.services import planning

DISCOVER_KEY = "discover_filters"
CATEGORIES = ("breakfast", "lunch", "dinner", "snack", "beverage", "dessert", "sauce", "other")
ALIASES = {
    "beverages": "beverage",
    "drink": "beverage",
    "drinks": "beverage",
    "snacks": "snack",
    "desserts": "dessert",
    "sauces": "sauce",
}


def preferences(user: User) -> dict[str, list[str]]:
    stored = (
        (user.profile.notification_preferences or {}).get(DISCOVER_KEY) if user.profile else None
    )
    values = stored.get("categories") if isinstance(stored, dict) else None
    selected = (
        set(values)
        if isinstance(values, list) and all(isinstance(v, str) for v in values)
        else set(CATEGORIES)
    )
    return {"categories": [category for category in CATEGORIES if category in selected]}


def filter_query(query: Select[Any], user: User) -> Select[Any]:
    selected = preferences(user)["categories"]
    if not selected:
        return query.where(false())
    raw = func.coalesce(func.nullif(func.lower(func.trim(Recipe.meal_type)), ""), "dinner")
    category = case(ALIASES, value=raw, else_=raw)
    terms = [category.in_([value for value in selected if value != "other"])]
    if "other" in selected:
        terms.append(category.not_in(CATEGORIES[:-1]))
    return query.where(or_(*terms))


def add_second_chances(
    db: Session, user: User, recipes: list[dict[str, Any]], group: Household | None = None
) -> None:
    """Annotate only the already authorized, filtered page. Never return voter identities."""
    if not recipes:
        return
    ids = [row["id"] for row in recipes]
    scope = group.id if group else None
    choices = (
        MealSwipe.recipe_id.in_(ids),
        MealSwipe.household_id == scope,
        MealSwipe.undone_at.is_(None),
    )
    liked = set(
        db.scalars(
            select(MealSwipe.recipe_id)
            .where(*choices, MealSwipe.user_id == user.id, MealSwipe.action == "add")
            .distinct()
        )
    )
    counts: dict[str, int] = {}
    excluded: set[str] = set()
    if group:
        zone = ZoneInfo(str((group.planning_settings or {}).get("time_zone", "UTC")))
        today = planning.now_utc().astimezone(zone).date()
        week = today - timedelta(days=today.weekday())
        start, end = planning.local_week_bounds(week, zone)
        counts = {
            recipe_id: total
            for recipe_id, total in db.execute(
                select(MealSwipe.recipe_id, func.count(func.distinct(MealSwipe.user_id)))
                .where(
                    *choices,
                    MealSwipe.action.in_(("add", "favorite")),
                    MealSwipe.created_at >= start,
                    MealSwipe.created_at < end,
                    MealSwipe.user_id != user.id,
                    MealSwipe.user_id.in_(
                        select(HouseholdMember.user_id).where(HouseholdMember.household_id == scope)
                    ),
                )
                .group_by(MealSwipe.recipe_id)
            )
        }
        excluded.update(
            db.scalars(
                select(MealProposal.recipe_id).where(
                    MealProposal.household_id == scope,
                    MealProposal.week_start == week,
                    MealProposal.recipe_id.in_(ids),
                    or_(
                        MealProposal.status != "pending",
                        MealProposal.id.in_(
                            select(MealProposalMember.proposal_id).where(
                                MealProposalMember.user_id == user.id
                            )
                        ),
                    ),
                )
            )
        )
    else:
        week = planning.week_start_for(user)
    excluded.update(
        value
        for value in db.scalars(
            select(WeeklyPlanSlot.recipe_id)
            .join(WeeklyPlan)
            .where(
                WeeklyPlan.household_id == scope,
                WeeklyPlan.user_id == (None if group else user.id),
                WeeklyPlan.week_start == week,
                WeeklyPlanSlot.recipe_id.in_(ids),
            )
        )
        if value is not None
    )
    for row in recipes:
        recipe_id = row["id"]
        row["weekly_group_likes"] = counts.get(recipe_id, 0)
        row["second_chance"] = bool(
            not row["is_hidden"]
            and recipe_id not in excluded
            and (row["is_favorite"] or recipe_id in liked or recipe_id in counts)
        )
