from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import Household, HouseholdMember, User
from app.schemas.common import GroceryAccess, GroupPermissions


def policy(group: Household) -> GroupPermissions:
    return GroupPermissions.model_validate((group.planning_settings or {}).get("permissions", {}))


def grocery_access(group: Household, role: str) -> GroceryAccess:
    if role == "owner":
        return "edit"
    rules = policy(group)
    if role == "admin":
        return rules.admin_grocery
    return rules.member_grocery if role == "member" else "none"


def can_plan(group: Household, role: str, *, workouts: bool = False) -> bool:
    if role != "admin":
        return role == "owner"
    rules = policy(group)
    return rules.admin_workouts if workouts else rules.admin_planning


def can_share(group: Household, role: str, *, workouts: bool = False) -> bool:
    rules = policy(group)
    allowed = rules.member_share_workouts if workouts else rules.member_share_recipes
    return role in ("owner", "admin") or (role == "member" and allowed)


def lock_membership(db: Session, user: User, group_id: str) -> tuple[Household, HouseholdMember]:
    group = db.scalar(
        select(Household)
        .where(Household.id == group_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    member = db.scalar(
        select(HouseholdMember)
        .where(HouseholdMember.household_id == group_id, HouseholdMember.user_id == user.id)
        .execution_options(populate_existing=True)
    )
    if not group or not member:
        raise HTTPException(404, "Group not found")
    return group, member


def change_role(db: Session, user: User, group_id: str, target_id: str, role: str) -> None:
    group, actor = lock_membership(db, user, group_id)
    if group.is_personal or actor.role != "owner":
        raise HTTPException(403, "Only the group owner can assign roles.")
    target = db.scalar(
        select(HouseholdMember)
        .where(HouseholdMember.household_id == group_id, HouseholdMember.user_id == target_id)
        .execution_options(populate_existing=True)
    )
    if not target:
        raise HTTPException(404, "Group member not found.")
    if target.role == "owner":
        raise HTTPException(409, "Transfer ownership first.")
    target.role = role
    db.commit()


def change_permissions(db: Session, user: User, group_id: str, update: GroupPermissions) -> None:
    group, actor = lock_membership(db, user, group_id)
    rules = policy(group)
    changes = update.model_dump(exclude_unset=True)
    if group.is_personal or not changes:
        raise HTTPException(422, "Choose a shared group and a permission.")
    if actor.role != "owner":
        if (
            actor.role != "admin"
            or not rules.admin_manage_members
            or changes.keys() - {"member_grocery", "member_share_recipes", "member_share_workouts"}
        ):
            raise HTTPException(403, "Only the owner can change these permissions.")
        levels = ("none", "view", "edit")
        if "member_grocery" in changes and levels.index(update.member_grocery) > levels.index(
            rules.admin_grocery
        ):
            raise HTTPException(403, "You cannot grant more grocery access than you have.")
    group.planning_settings = {
        **(group.planning_settings or {}),
        "permissions": rules.model_dump() | changes,
    }
    db.commit()
