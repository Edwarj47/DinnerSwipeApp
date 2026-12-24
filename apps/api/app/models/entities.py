from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    event,
)
from sqlalchemy.orm import Mapped, Session, mapped_column, relationship

from app.models.base import Base


def uuid_str() -> str:
    return str(uuid.uuid4())


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False
    )


class User(Base, TimestampMixin):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    session_version: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    terms_accepted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    privacy_accepted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    legal_acceptance_version: Mapped[str | None] = mapped_column(String(40), nullable=True)
    fatsecret_terms_version: Mapped[str | None] = mapped_column(String(40), nullable=True)
    fatsecret_terms_accepted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    profile: Mapped[UserProfile] = relationship(back_populates="user", uselist=False)


class OfflineReceipt(Base, TimestampMixin):
    __tablename__ = "offline_receipts"
    __table_args__ = (UniqueConstraint("user_id", "operation_id"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    operation_id: Mapped[str] = mapped_column(String(36), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    result: Mapped[dict[str, object]] = mapped_column(JSON, nullable=False)


class EmailVerificationToken(Base, TimestampMixin):
    __tablename__ = "email_verification_tokens"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class PasswordResetToken(Base, TimestampMixin):
    __tablename__ = "password_reset_tokens"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class RefreshToken(Base, TimestampMixin):
    __tablename__ = "refresh_tokens"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    replaced_by_token_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    ip_address: Mapped[str | None] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(255), nullable=True)


class UserSubscription(Base, TimestampMixin):
    __tablename__ = "user_subscriptions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), unique=True, index=True)
    plan_key: Mapped[str] = mapped_column(String(64), default="macro_tracker_monthly")
    status: Mapped[str] = mapped_column(String(32), default="inactive", index=True)
    source: Mapped[str] = mapped_column(String(32), default="stripe")
    stripe_customer_id: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    stripe_subscription_id: Mapped[str | None] = mapped_column(
        String(120), nullable=True, unique=True
    )
    stripe_price_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    fee_waiver_code_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    metadata_json: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)


class ComplimentaryPremiumAccess(Base, TimestampMixin):
    __tablename__ = "complimentary_premium_access"
    __table_args__ = (
        CheckConstraint(
            "(started_at IS NULL AND ends_at IS NULL) OR "
            "(started_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > started_at)",
            name="ck_complimentary_access_dates",
        ),
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    offer_key: Mapped[str] = mapped_column(String(64), nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class MacroProfileTarget(Base, TimestampMixin):
    __tablename__ = "macro_profile_targets"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), unique=True, index=True)
    daily_calories: Mapped[int | None] = mapped_column(Integer, nullable=True)
    daily_protein_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    daily_carbs_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    daily_fat_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    daily_sodium_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    goal: Mapped[str | None] = mapped_column(String(80), nullable=True)


class Household(Base, TimestampMixin):
    __tablename__ = "households"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    sharing_scope: Mapped[str] = mapped_column(String(16), default="both", server_default="both")
    is_personal: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    invite_code: Mapped[str | None] = mapped_column(String(16), unique=True, nullable=True)
    allergen_filter_mode: Mapped[str] = mapped_column(String(16), default="warn", nullable=False)
    dislike_filter_mode: Mapped[str] = mapped_column(String(16), default="warn", nullable=False)
    planning_settings: Mapped[dict[str, object]] = mapped_column(
        JSON, default=dict, server_default="{}"
    )


class HouseholdMember(Base, TimestampMixin):
    __tablename__ = "household_members"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    role: Mapped[str] = mapped_column(String(32), default="owner")
    __table_args__ = (UniqueConstraint("household_id", "user_id"),)


class UserProfile(Base, TimestampMixin):
    __tablename__ = "user_profiles"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), unique=True, index=True)
    household_id: Mapped[str | None] = mapped_column(ForeignKey("households.id"), nullable=True)
    household_size: Mapped[int] = mapped_column(Integer, default=2)
    weekly_meal_target: Mapped[int] = mapped_column(Integer, default=5)
    max_cook_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    difficulty_preference: Mapped[str | None] = mapped_column(String(32), nullable=True)
    dietary_preferences: Mapped[list[str]] = mapped_column(JSON, default=list)
    allergens: Mapped[list[str]] = mapped_column(JSON, default=list)
    disliked_ingredients: Mapped[list[str]] = mapped_column(JSON, default=list)
    favorite_proteins: Mapped[list[str]] = mapped_column(JSON, default=list)
    budget_preference: Mapped[str | None] = mapped_column(String(32), nullable=True)
    walmart_zip: Mapped[str | None] = mapped_column(String(16), nullable=True)
    preferred_grocery_retailer: Mapped[str] = mapped_column(String(32), default="walmart")
    notification_preferences: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    tutorial_completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    tutorial_dismissed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    tutorial_version_seen: Mapped[str | None] = mapped_column(String(40), nullable=True)
    user: Mapped[User] = relationship(back_populates="profile")


class Recipe(Base, TimestampMixin):
    __tablename__ = "recipes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    owner_user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id"), nullable=True, index=True
    )
    household_id: Mapped[str | None] = mapped_column(
        ForeignKey("households.id"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(240), nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    photo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    photo_source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    photo_attribution: Mapped[str | None] = mapped_column(Text, nullable=True)
    servings: Mapped[int] = mapped_column(Integer, default=4)
    prep_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cook_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    difficulty: Mapped[str] = mapped_column(String(32), default="easy")
    cuisine: Mapped[str | None] = mapped_column(String(80), nullable=True)
    meal_type: Mapped[str] = mapped_column(String(64), default="dinner")
    source_type: Mapped[str] = mapped_column(String(64), default="manual", index=True)
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_title: Mapped[str | None] = mapped_column(Text, nullable=True)
    original_imported_row: Mapped[dict[str, object] | None] = mapped_column(JSON, nullable=True)
    import_batch_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    validation_status: Mapped[str] = mapped_column(String(32), default="approved", index=True)
    validation_warnings: Mapped[list[str]] = mapped_column(JSON, default=list)
    duplicate_status: Mapped[str] = mapped_column(String(32), default="new")
    archived_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[str] = mapped_column(String(64), default="seed")
    ai_confidence: Mapped[dict[str, object] | None] = mapped_column(JSON, nullable=True)
    content_hash: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    image_status: Mapped[str] = mapped_column(String(32), default="pending")
    ingredients: Mapped[list[RecipeIngredient]] = relationship(
        cascade="all, delete-orphan", order_by="RecipeIngredient.sort_order"
    )
    instructions: Mapped[list[RecipeInstructionStep]] = relationship(
        cascade="all, delete-orphan", order_by="RecipeInstructionStep.step_number"
    )
    tags: Mapped[list[RecipeTag]] = relationship(cascade="all, delete-orphan")


class RecipeIngredient(Base, TimestampMixin):
    __tablename__ = "recipe_ingredients"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    original_text: Mapped[str] = mapped_column(Text, nullable=False)
    normalized_name: Mapped[str] = mapped_column(String(180), nullable=False, index=True)
    quantity: Mapped[float | None] = mapped_column(Float, nullable=True)
    unit: Mapped[str | None] = mapped_column(String(32), nullable=True)
    preparation_note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_optional: Mapped[bool] = mapped_column(Boolean, default=False)
    section: Mapped[str | None] = mapped_column(String(120), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)


class RecipeInstructionStep(Base, TimestampMixin):
    __tablename__ = "recipe_instruction_steps"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    step_number: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    section: Mapped[str | None] = mapped_column(String(120), nullable=True)
    timer_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)


class RecipeTag(Base, TimestampMixin):
    __tablename__ = "recipe_tags"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    tag: Mapped[str] = mapped_column(String(80), index=True)
    __table_args__ = (UniqueConstraint("recipe_id", "tag"),)


class RecipeMacroProfile(Base, TimestampMixin):
    __tablename__ = "recipe_macro_profiles"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), unique=True, index=True)
    calories_per_serving: Mapped[float | None] = mapped_column(Float, nullable=True)
    protein_g_per_serving: Mapped[float | None] = mapped_column(Float, nullable=True)
    carbs_g_per_serving: Mapped[float | None] = mapped_column(Float, nullable=True)
    fat_g_per_serving: Mapped[float | None] = mapped_column(Float, nullable=True)
    fiber_g_per_serving: Mapped[float | None] = mapped_column(Float, nullable=True)
    sodium_mg_per_serving: Mapped[float | None] = mapped_column(Float, nullable=True)
    source: Mapped[str] = mapped_column(String(64), default="manual")
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    needs_review: Mapped[bool] = mapped_column(Boolean, default=True)


class RecipePhoto(Base, TimestampMixin):
    __tablename__ = "recipe_photos"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    attribution: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="pending")


class RecipeSource(Base, TimestampMixin):
    __tablename__ = "recipe_sources"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    source_type: Mapped[str] = mapped_column(String(64), nullable=False)
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_title: Mapped[str | None] = mapped_column(Text, nullable=True)
    provenance: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)


class RecipeVersion(Base, TimestampMixin):
    __tablename__ = "recipe_versions"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict[str, object]] = mapped_column(JSON, nullable=False)


class WeeklyPlan(Base, TimestampMixin):
    __tablename__ = "weekly_plans"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True, nullable=True)
    household_id: Mapped[str | None] = mapped_column(
        ForeignKey("households.id"), index=True, nullable=True
    )
    week_start: Mapped[date] = mapped_column(Date, index=True)
    meal_target: Mapped[int] = mapped_column(Integer, default=5)
    __table_args__ = (
        UniqueConstraint("user_id", "week_start"),
        UniqueConstraint("household_id", "week_start"),
        CheckConstraint("(user_id IS NULL) <> (household_id IS NULL)", name="ck_weekly_plan_scope"),
    )


class WeeklyPlanSlot(Base, TimestampMixin):
    __tablename__ = "weekly_plan_slots"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    weekly_plan_id: Mapped[str] = mapped_column(ForeignKey("weekly_plans.id"), index=True)
    slot_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    slot_type: Mapped[str] = mapped_column(String(32), default="meal")
    recipe_id: Mapped[str | None] = mapped_column(ForeignKey("recipes.id"), nullable=True)
    servings: Mapped[int] = mapped_column(Integer, default=4)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    history_snapshot: Mapped[dict[str, object] | None] = mapped_column(JSON, nullable=True)


class MealSwipe(Base, TimestampMixin):
    __tablename__ = "meal_swipes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    session_id: Mapped[str] = mapped_column(String(36), index=True)
    request_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    household_id: Mapped[str | None] = mapped_column(
        ForeignKey("households.id"), nullable=True, index=True
    )
    proposal_id: Mapped[str | None] = mapped_column(ForeignKey("meal_proposals.id"), nullable=True)
    planned_slot_id: Mapped[str | None] = mapped_column(
        ForeignKey("weekly_plan_slots.id", ondelete="SET NULL"), nullable=True
    )
    undone_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    __table_args__ = (
        UniqueConstraint("user_id", "request_id", name="uq_meal_swipe_request"),
        Index("ix_meal_swipes_user_created", "user_id", "created_at"),
    )


class MealMacroConfirmation(Base, TimestampMixin):
    __tablename__ = "meal_macro_confirmations"
    __allow_unmapped__ = True
    _calculator_checked: bool = False
    _calculator_id: str | None = None
    _calculator_values: dict[str, float | None] | None = None
    _temporary_nutrition: bool = False
    _nutrition_unavailable: bool = False
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    recipe_id: Mapped[str | None] = mapped_column(
        ForeignKey("recipes.id"), nullable=True, index=True
    )
    weekly_plan_slot_id: Mapped[str | None] = mapped_column(
        ForeignKey("weekly_plan_slots.id"), nullable=True, index=True
    )
    entry_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    meal_label: Mapped[str | None] = mapped_column(String(32), nullable=True)
    meal_date: Mapped[date] = mapped_column(Date, index=True)
    status: Mapped[str] = mapped_column(String(16), default="ate")
    servings_consumed: Mapped[float] = mapped_column(Float, default=1.0)
    calories: Mapped[float | None] = mapped_column(Float, nullable=True)
    protein_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    carbs_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    fat_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    fiber_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    sodium_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    macro_source: Mapped[str] = mapped_column(String(64), default="unmatched_recipe")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class WeeklyPlanVote(Base, TimestampMixin):
    __tablename__ = "weekly_plan_votes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    weekly_plan_id: Mapped[str] = mapped_column(ForeignKey("weekly_plans.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    vote: Mapped[str] = mapped_column(String(16), default="yes")
    __table_args__ = (UniqueConstraint("weekly_plan_id", "user_id", "recipe_id"),)


class HouseholdVote(Base, TimestampMixin):
    __tablename__ = "household_votes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    week_start: Mapped[date] = mapped_column(Date, index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    vote: Mapped[str] = mapped_column(String(16), default="yes")
    __table_args__ = (UniqueConstraint("household_id", "week_start", "user_id", "recipe_id"),)


class HouseholdRecipe(Base, TimestampMixin):
    __tablename__ = "household_recipes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    __table_args__ = (UniqueConstraint("household_id", "recipe_id"),)


class HouseholdDiscoverChoice(Base, TimestampMixin):
    __tablename__ = "household_discover_choices"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    __table_args__ = (UniqueConstraint("household_id", "recipe_id"),)


class MealProposal(Base, TimestampMixin):
    __tablename__ = "meal_proposals"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    household_id: Mapped[str] = mapped_column(ForeignKey("households.id"), index=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    week_start: Mapped[date] = mapped_column(Date, index=True)
    status: Mapped[str] = mapped_column(String(16), default="pending")
    planned_slot_id: Mapped[str | None] = mapped_column(
        ForeignKey("weekly_plan_slots.id"), nullable=True
    )
    __table_args__ = (UniqueConstraint("household_id", "week_start", "recipe_id"),)


class MealProposalMember(Base, TimestampMixin):
    __tablename__ = "meal_proposal_members"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    proposal_id: Mapped[str] = mapped_column(ForeignKey("meal_proposals.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    __table_args__ = (UniqueConstraint("proposal_id", "user_id"),)


class Favorite(Base, TimestampMixin):
    __tablename__ = "favorites"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    __table_args__ = (UniqueConstraint("user_id", "recipe_id"),)


class HiddenRecipe(Base, TimestampMixin):
    __tablename__ = "hidden_recipes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), index=True)
    __table_args__ = (UniqueConstraint("user_id", "recipe_id"),)


class PantryItem(Base, TimestampMixin):
    __tablename__ = "pantry_items"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True, nullable=True)
    household_id: Mapped[str | None] = mapped_column(
        ForeignKey("households.id"), index=True, nullable=True
    )
    normalized_name: Mapped[str] = mapped_column(String(180), nullable=False)
    category: Mapped[str] = mapped_column(String(80), default="pantry")
    coverage_mode: Mapped[str] = mapped_column(String(16), default="legacy")
    quantity: Mapped[float | None] = mapped_column(Float, nullable=True)
    unit: Mapped[str | None] = mapped_column(String(32), nullable=True)
    week_start: Mapped[date | None] = mapped_column(Date, nullable=True)
    requirements_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    __table_args__ = (
        UniqueConstraint("user_id", "normalized_name"),
        UniqueConstraint("household_id", "normalized_name"),
        CheckConstraint("(user_id IS NULL) <> (household_id IS NULL)", name="ck_pantry_scope"),
    )


class GroceryList(Base, TimestampMixin):
    __tablename__ = "grocery_lists"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True, nullable=True)
    household_id: Mapped[str | None] = mapped_column(
        ForeignKey("households.id"), index=True, nullable=True
    )
    weekly_plan_id: Mapped[str] = mapped_column(ForeignKey("weekly_plans.id"), index=True)
    __table_args__ = (
        UniqueConstraint("household_id", "weekly_plan_id"),
        CheckConstraint("(user_id IS NULL) <> (household_id IS NULL)", name="ck_grocery_scope"),
    )


class GroceryListItem(Base, TimestampMixin):
    __tablename__ = "grocery_list_items"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    grocery_list_id: Mapped[str] = mapped_column(ForeignKey("grocery_lists.id"), index=True)
    normalized_name: Mapped[str] = mapped_column(String(180), nullable=False)
    display_name: Mapped[str] = mapped_column(String(180), nullable=False)
    quantity: Mapped[float | None] = mapped_column(Float, nullable=True)
    required_quantity: Mapped[float | None] = mapped_column(Float, nullable=True)
    unit: Mapped[str | None] = mapped_column(String(32), nullable=True)
    category: Mapped[str] = mapped_column(String(80), default="uncategorized")
    is_checked: Mapped[bool] = mapped_column(Boolean, default=False)
    walmart_search_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    match_status: Mapped[str] = mapped_column(String(32), default="unmatched")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class RetailerProductPreference(Base, TimestampMixin):
    __tablename__ = "retailer_product_preferences"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    normalized_name: Mapped[str] = mapped_column(String(180), nullable=False)
    retailer: Mapped[str] = mapped_column(String(64), nullable=False)
    product_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    product_url: Mapped[str | None] = mapped_column(Text, nullable=True)


class ImportBatch(Base, TimestampMixin):
    __tablename__ = "import_batches"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    status: Mapped[str] = mapped_column(String(32), default="file_uploaded")
    source_type: Mapped[str] = mapped_column(String(16), nullable=False)
    summary: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)


class ImportFile(Base, TimestampMixin):
    __tablename__ = "import_files"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    import_batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id"), index=True)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(120), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    stored_path: Mapped[str] = mapped_column(Text, nullable=False)
    headers: Mapped[list[str]] = mapped_column(JSON, default=list)


class ImportMappingTemplate(Base, TimestampMixin):
    __tablename__ = "import_mapping_templates"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    mapping: Mapped[dict[str, str]] = mapped_column(JSON, nullable=False)


class ImportRow(Base, TimestampMixin):
    __tablename__ = "import_rows"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    import_batch_id: Mapped[str] = mapped_column(ForeignKey("import_batches.id"), index=True)
    row_number: Mapped[int] = mapped_column(Integer, nullable=False)
    raw_data: Mapped[dict[str, object]] = mapped_column(JSON, nullable=False)
    normalized_data: Mapped[dict[str, object] | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="parsed")
    duplicate_status: Mapped[str] = mapped_column(String(32), default="new")
    warnings: Mapped[list[str]] = mapped_column(JSON, default=list)
    committed_recipe_id: Mapped[str | None] = mapped_column(String(36), nullable=True)


class ImportRowError(Base, TimestampMixin):
    __tablename__ = "import_row_errors"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    import_row_id: Mapped[str] = mapped_column(ForeignKey("import_rows.id"), index=True)
    field: Mapped[str] = mapped_column(String(80), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(String(16), default="error")


class IngestionJob(Base, TimestampMixin):
    __tablename__ = "ingestion_jobs"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    job_type: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="queued", index=True)
    progress: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)


class UrlIngestionCandidate(Base, TimestampMixin):
    __tablename__ = "url_ingestion_candidates"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    job_id: Mapped[str | None] = mapped_column(ForeignKey("ingestion_jobs.id"), nullable=True)
    source_url: Mapped[str] = mapped_column(Text, nullable=False)
    extracted_data: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    raw_snapshot: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    confidence: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(32), default="requires_review")
    validation_warnings: Mapped[list[str]] = mapped_column(JSON, default=list)
    approved_recipe_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    rejected_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ValidationResult(Base, TimestampMixin):
    __tablename__ = "validation_results"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    errors: Mapped[list[str]] = mapped_column(JSON, default=list)
    warnings: Mapped[list[str]] = mapped_column(JSON, default=list)
    can_approve: Mapped[bool] = mapped_column(Boolean, default=False)


class AuditEvent(Base, TimestampMixin):
    __tablename__ = "audit_events"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=uuid_str)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    event_type: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    entity_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    entity_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    payload: Mapped[dict[str, object]] = mapped_column(JSON, default=dict)


Index("ix_recipes_owner_status", Recipe.owner_user_id, Recipe.validation_status, Recipe.archived_at)
Index(
    "ix_meal_macro_confirmations_user_date",
    MealMacroConfirmation.user_id,
    MealMacroConfirmation.meal_date,
)


@event.listens_for(Session, "before_flush")
def capture_weekly_selections(session: Session, flush_context: object, instances: object) -> None:
    from app.services.week_history import capture_slots

    capture_slots(session)
