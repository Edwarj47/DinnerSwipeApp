from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from app.api.deps import BasicUser, DbDep
from app.models.entities import (
    GroceryList,
    GroceryListItem,
    PantryItem,
    User,
    UserProfile,
    WeeklyPlan,
)
from app.schemas.common import (
    GroceryManualItemIn,
    GroceryPreferences,
    PantryCoverageIn,
    PantryItemIn,
)
from app.services.grocery_groups import recipe_grocery_groups
from app.services.pantry import (
    grocery_requirements,
    pantry_adjusted_requirements,
    requirement_fingerprint,
    unit_key,
    update_manual_pantry,
)
from app.services.parsing import item_parts, normalize_name
from app.services.recipes import category_for, get_or_create_current_plan, regenerate_grocery_list
from app.services.retailers import WalmartSearchLinkAdapter, get_retailer_adapter

router = APIRouter(prefix="/grocery-lists", tags=["grocery-lists"])
group_router = APIRouter(
    prefix="/households/{household_id}/grocery-lists", tags=["group-groceries"]
)


def _organization(profile: UserProfile) -> dict[str, Any]:
    stored = (profile.notification_preferences or {}).get("grocery_organization")
    if not isinstance(stored, dict):
        return {}
    result = {
        key: stored[key] for key in ("stores", "categories") if isinstance(stored.get(key), dict)
    }
    if stored.get("view") in ("category", "recipe", "store"):
        result["view"] = stored["view"]
    return result


@router.patch("/preferences")
def organize_groceries(
    payload: GroceryPreferences, db: DbDep, current_user: BasicUser
) -> dict[str, str]:
    profile = db.scalar(
        select(UserProfile)
        .where(UserProfile.user_id == current_user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    assert profile is not None
    preferences = dict(profile.notification_preferences or {})
    organization = _organization(profile)
    if payload.view:
        organization["view"] = payload.view
    if payload.stores is not None:
        organization["stores"] = payload.stores
    if payload.item:
        key = normalize_name(payload.item)
        categories = dict(organization.get("categories", {}))
        if payload.category:
            categories[key] = payload.category
        else:
            categories.pop(key, None)
        if len(categories) > 1000:
            raise HTTPException(status_code=422, detail="Too many custom grocery categories.")
        organization["categories"] = categories
    profile.notification_preferences = {**preferences, "grocery_organization": organization}
    db.commit()
    return {"status": "updated"}


def _plan(
    db: Session, user: User, household_id: str | None = None, *, lock: bool = False
) -> WeeklyPlan:
    if household_id:
        from app.services.group_planning import current_plan

        return current_plan(db, user, household_id, groceries="edit" if lock else "view")
    return get_or_create_current_plan(db, user, lock=lock)


def _scope(
    model: type[GroceryList] | type[PantryItem], user: User, household_id: str | None
) -> ColumnElement[bool]:
    return model.household_id == household_id if household_id else model.user_id == user.id


@router.post("/current/regenerate")
@group_router.post("/current/regenerate")
def regenerate(
    db: DbDep, current_user: BasicUser, household_id: str | None = None
) -> dict[str, object]:
    plan = _plan(db, current_user, household_id, lock=True)
    grocery = regenerate_grocery_list(db, current_user, plan, preserve_edits=True, commit=False)
    return list_current(db, current_user, grocery.id, household_id)


@router.get("/current")
@group_router.get("/current")
def list_current(
    db: DbDep,
    current_user: BasicUser,
    grocery_id: str | None = None,
    household_id: str | None = None,
) -> dict[str, object]:
    plan = _plan(db, current_user, household_id)
    grocery = db.get(GroceryList, grocery_id) if grocery_id else None
    if grocery and (
        (
            grocery.household_id != household_id
            if household_id
            else grocery.user_id != current_user.id
        )
        or grocery.weekly_plan_id != plan.id
    ):
        raise HTTPException(404, "Grocery list not found")
    if not grocery:
        grocery = db.scalar(
            select(GroceryList).where(
                _scope(GroceryList, current_user, household_id),
                GroceryList.weekly_plan_id == plan.id,
            )
        )
    if not grocery:
        grocery = regenerate_grocery_list(db, current_user, plan, commit=False)
    items = db.scalars(
        select(GroceryListItem)
        .where(GroceryListItem.grocery_list_id == grocery.id)
        .order_by(GroceryListItem.category, GroceryListItem.display_name)
    ).all()
    adapter = get_retailer_adapter(current_user.profile.preferred_grocery_retailer)
    organization = _organization(current_user.profile)
    stores = organization.get("stores", {})
    # A purchase and pantry coverage are independent. Never overwrite a user's check.
    zero_names = {item.normalized_name for item in items if item.quantity == 0}
    stock = (
        {
            row.normalized_name: row
            for row in db.scalars(
                select(PantryItem).where(
                    _scope(PantryItem, current_user, household_id),
                    PantryItem.normalized_name.in_(zero_names),
                )
            )
        }
        if zero_names
        else {}
    )
    serialized = []
    for item in items:
        entry = stock.get(item.normalized_name)
        covered = (
            item.quantity == 0
            and entry is not None
            and (
                entry.coverage_mode == "legacy"
                or (entry.coverage_mode == "enough" and entry.week_start == plan.week_start)
                or (
                    entry.coverage_mode == "quantity"
                    and unit_key(item.unit) == unit_key(entry.unit)
                    and item.required_quantity is not None
                    and 0 < item.required_quantity <= (entry.quantity or 0)
                )
            )
        )
        category = organization.get("categories", {}).get(item.normalized_name, item.category)
        retailer = get_retailer_adapter(stores.get(category, adapter.retailer_name))
        label, parsed_quantity, parsed_unit = item_parts(item.display_name)
        product = " ".join(label.lower().split()) or item.normalized_name
        serialized.append(
            {
                "id": item.id,
                "revision": item.updated_at.isoformat(),
                "normalized_name": item.normalized_name,
                "display_name": label,
                "quantity": item.quantity if item.quantity is not None else parsed_quantity,
                "required_quantity": item.required_quantity,
                "unit": item.unit or parsed_unit,
                "category": category,
                "is_checked": item.is_checked or covered,
                "pantry_covered": covered,
                "walmart_search_url": WalmartSearchLinkAdapter().build_search_url(product),
                "retailer_name": retailer.retailer_name,
                "retailer_display_name": retailer.display_name,
                "retailer_search_url": retailer.build_search_url(product),
                "match_status": item.match_status,
                "notes": item.notes,
            }
        )
    db.commit()
    return {
        "id": grocery.id,
        "household_id": household_id,
        "weekly_plan_id": plan.id,
        "retailer_name": adapter.retailer_name,
        "retailer_display_name": adapter.display_name,
        "view": organization.get("view", "category"),
        "stores": stores,
        "items": serialized,
        "recipe_groups": recipe_grocery_groups(db, plan, serialized),
        "pantry_coverage_version": 1,
    }


def _owned_grocery_item(
    db: DbDep, current_user: BasicUser, item_id: str, household_id: str | None = None
) -> GroceryListItem:
    if household_id:
        from app.services.group_planning import authorize

        authorize(db, current_user, household_id, groceries="edit")
    item = db.scalar(
        select(GroceryListItem)
        .join(GroceryList, GroceryList.id == GroceryListItem.grocery_list_id)
        .where(GroceryListItem.id == item_id, _scope(GroceryList, current_user, household_id))
        .with_for_update(of=GroceryListItem)
    )
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    return item


@router.post("/current/items")
@group_router.post("/current/items")
def add_manual_item(
    payload: GroceryManualItemIn,
    db: DbDep,
    current_user: BasicUser,
    household_id: str | None = None,
) -> dict[str, str]:
    plan = _plan(db, current_user, household_id, lock=True)
    grocery = db.scalar(
        select(GroceryList).where(
            _scope(GroceryList, current_user, household_id), GroceryList.weekly_plan_id == plan.id
        )
    )
    if not grocery:
        grocery = regenerate_grocery_list(db, current_user, plan, commit=False)
    product, amount, measure = item_parts(payload.display_name)
    normalized_name = normalize_name(product)
    quantity = payload.quantity if payload.quantity is not None else amount
    if not normalized_name:
        raise HTTPException(status_code=400, detail="Item name is required")
    unit = payload.unit.strip() if payload.unit else measure
    item = GroceryListItem(
        grocery_list_id=grocery.id,
        normalized_name=normalized_name,
        display_name=product,
        quantity=quantity,
        required_quantity=quantity,
        unit=unit or None,
        category=payload.category.strip().lower() or "household",
        walmart_search_url=WalmartSearchLinkAdapter().build_search_url(normalized_name),
        match_status="manual",
        notes=payload.notes,
    )
    db.add(item)
    db.flush()
    update_manual_pantry(
        db, current_user.id, plan, grocery.id, grocery_requirements(db, plan), normalized_name
    )
    db.commit()
    return {"id": item.id}


@router.patch("/items/{item_id}")
@group_router.patch("/items/{item_id}")
def update_item(
    item_id: str,
    payload: dict[str, object],
    db: DbDep,
    current_user: BasicUser,
    household_id: str | None = None,
) -> dict[str, str]:
    item = _owned_grocery_item(db, current_user, item_id, household_id)
    allowed = {"is_checked", "quantity", "unit", "display_name", "notes"}
    for key, value in payload.items():
        if key in allowed:
            setattr(item, key, value)
    db.commit()
    return {"status": "updated"}


@router.delete("/items/{item_id}")
@group_router.delete("/items/{item_id}")
def delete_item(
    item_id: str, db: DbDep, current_user: BasicUser, household_id: str | None = None
) -> dict[str, str]:
    item = _owned_grocery_item(db, current_user, item_id, household_id)
    db.delete(item)
    db.commit()
    return {"status": "deleted"}


@router.get("/pantry")
@group_router.get("/pantry")
def pantry(
    db: DbDep, current_user: BasicUser, household_id: str | None = None
) -> list[dict[str, object]]:
    plan = _plan(db, current_user, household_id)
    items = db.scalars(
        select(PantryItem).where(_scope(PantryItem, current_user, household_id))
    ).all()
    requirements = grocery_requirements(db, plan)
    db.commit()
    return [
        {
            "id": item.id,
            "normalized_name": item.normalized_name,
            "category": item.category,
            "coverage_mode": item.coverage_mode,
            "quantity": item.quantity,
            "unit": item.unit,
            "week_start": item.week_start,
            "needs_confirmation": item.coverage_mode == "enough"
            and (
                item.week_start != plan.week_start
                or item.requirements_fingerprint
                != requirement_fingerprint(requirements, item.normalized_name)
            ),
        }
        for item in items
    ]


@router.post("/pantry")
@group_router.post("/pantry")
def update_pantry(
    payload: PantryItemIn, db: DbDep, current_user: BasicUser, household_id: str | None = None
) -> dict[str, str]:
    normalized_name = normalize_name(payload.normalized_name)
    if not normalized_name:
        raise HTTPException(status_code=400, detail="Pantry item name is required")
    plan = _plan(db, current_user, household_id, lock=True)
    item = _save_pantry(db, current_user, plan, normalized_name, payload, source=None)
    db.commit()
    return {"id": item.id}


def _save_pantry(
    db: DbDep,
    current_user: BasicUser,
    plan: WeeklyPlan,
    normalized_name: str,
    payload: PantryCoverageIn,
    *,
    source: GroceryListItem | None,
) -> PantryItem:
    if payload.coverage_mode == "quantity" and payload.quantity is None:
        raise HTTPException(422, "Enter the amount available in your pantry")
    item = db.scalar(
        select(PantryItem).where(
            _scope(PantryItem, current_user, plan.household_id),
            PantryItem.normalized_name == normalized_name,
        )
    )
    if not item:
        if source is None:
            raise HTTPException(409, "Add pantry items from your grocery list.")
        item = PantryItem(
            user_id=None if plan.household_id else current_user.id,
            household_id=plan.household_id,
            normalized_name=normalized_name,
            category=source.category,
        )
        db.add(item)
    item.coverage_mode = payload.coverage_mode
    item.quantity = payload.quantity if payload.coverage_mode == "quantity" else None
    item.unit = payload.unit.strip() or None if payload.unit else None
    item.week_start = plan.week_start if payload.coverage_mode == "enough" else None
    item.requirements_fingerprint = (
        requirement_fingerprint(grocery_requirements(db, plan), normalized_name)
        if payload.coverage_mode == "enough"
        else None
    )
    db.flush()
    _refresh_pantry_list(db, current_user, plan, normalized_name)
    return item


@router.post("/items/{item_id}/pantry")
@group_router.post("/items/{item_id}/pantry")
def item_to_pantry(
    item_id: str,
    db: DbDep,
    current_user: BasicUser,
    payload: PantryCoverageIn | None = None,
    household_id: str | None = None,
) -> dict[str, str]:
    plan = _plan(db, current_user, household_id, lock=True)
    item = _owned_grocery_item(db, current_user, item_id, household_id)
    grocery = db.get(GroceryList, item.grocery_list_id)
    if not grocery or grocery.weekly_plan_id != plan.id:
        raise HTTPException(409, "Refresh this week's grocery list first")
    pantry_item = _save_pantry(
        db, current_user, plan, item.normalized_name, payload or PantryCoverageIn(), source=item
    )
    db.commit()
    return {"id": pantry_item.id}


@router.delete("/pantry/{item_id}")
@group_router.delete("/pantry/{item_id}")
def delete_pantry(
    item_id: str, db: DbDep, current_user: BasicUser, household_id: str | None = None
) -> dict[str, str]:
    plan = _plan(db, current_user, household_id, lock=True)
    item = db.scalar(
        select(PantryItem).where(
            PantryItem.id == item_id, _scope(PantryItem, current_user, household_id)
        )
    )
    if not item:
        raise HTTPException(status_code=404, detail="Pantry item not found")
    name = item.normalized_name
    db.delete(item)
    db.flush()
    _refresh_pantry_list(db, current_user, plan, name)
    db.commit()
    return {"status": "deleted"}


def _refresh_pantry_list(
    db: DbDep,
    current_user: BasicUser,
    plan: WeeklyPlan,
    name: str,
) -> None:
    grocery = db.scalar(
        select(GroceryList).where(
            _scope(GroceryList, current_user, plan.household_id),
            GroceryList.weekly_plan_id == plan.id,
        )
    )
    if not grocery:
        regenerate_grocery_list(db, current_user, plan, preserve_edits=True, commit=False)
        return
    requirements = grocery_requirements(db, plan)
    desired = {
        key: bucket
        for key, bucket in pantry_adjusted_requirements(
            db, current_user.id, plan, requirements
        ).items()
        if key[0] == name
    }
    rows = db.scalars(
        select(GroceryListItem).where(
            GroceryListItem.grocery_list_id == grocery.id,
            GroceryListItem.normalized_name == name,
            GroceryListItem.match_status != "manual",
        )
    ).all()
    for row in rows:
        bucket = desired.pop((row.normalized_name, unit_key(row.unit)), None)
        if bucket is None:
            db.delete(row)
        else:
            row.quantity = round(bucket["quantity"], 2) if bucket["quantity"] is not None else None
            row.required_quantity = bucket["required_quantity"]
            row.notes = bucket["notes"]
    for bucket in desired.values():
        db.add(
            GroceryListItem(
                grocery_list_id=grocery.id,
                normalized_name=name,
                display_name=bucket["display_name"],
                quantity=round(bucket["quantity"], 2) if bucket["quantity"] is not None else None,
                required_quantity=bucket["required_quantity"],
                unit=bucket["unit"],
                category=category_for(name),
                walmart_search_url=WalmartSearchLinkAdapter().build_search_url(name),
                match_status="search_link",
                notes=bucket["notes"],
            )
        )
    update_manual_pantry(db, current_user.id, plan, grocery.id, requirements, name)
