from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    HttpUrl,
    field_validator,
    model_validator,
)

from app.core.meal_categories import normalize_beverage_category
from app.schemas.photo_credit import PhotoCredit


class ApiModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class WeeklyPlanningUpdate(ApiModel):
    mode: Literal["manual", "automatic"]
    reset_day: int = Field(ge=0, le=6)
    notify: bool
    time_zone: str = Field(min_length=1, max_length=80)
    initialize_only: bool = False

    @field_validator("time_zone")
    @classmethod
    def valid_time_zone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Choose a valid IANA time zone.") from exc
        return value


class TokenPair(ApiModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    web_session: bool = False


class RegisterRequest(ApiModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    terms_accepted: bool = False
    privacy_accepted: bool = False
    legal_document_version: str = Field(default="2026-11-17", min_length=1, max_length=40)


class LoginRequest(ApiModel):
    email: EmailStr
    password: str


class RefreshRequest(ApiModel):
    refresh_token: str | None = Field(default=None, max_length=1024)


class LogoutRequest(ApiModel):
    refresh_token: str | None = None


class AuthStatus(ApiModel):
    user_id: str
    email: EmailStr
    email_verified: bool
    smtp_configured: bool
    content_automation_enabled: bool = False


class VerifyEmailRequest(ApiModel):
    token: str = Field(min_length=20, max_length=300)


class PasswordResetRequest(ApiModel):
    email: EmailStr


class PasswordResetConfirm(ApiModel):
    token: str = Field(min_length=20, max_length=300)
    password: str = Field(min_length=8, max_length=128)


class ChangePasswordRequest(ApiModel):
    current_password: str = Field(min_length=8, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class AccountDeletionRequest(ApiModel):
    current_password: str = Field(min_length=8, max_length=128)
    confirmation: str = Field(pattern="^DELETE$")


class AccountErasureConfirm(AccountDeletionRequest):
    billing_acknowledged: bool = False


class SubscriptionPlanStatus(ApiModel):
    tier: Literal["basic", "premium"]
    plan_key: str
    display_name: str
    description: str
    monthly_price_cents: int
    stripe_configured: bool
    active: bool


class PremiumStatus(ApiModel):
    native_provider: Literal["apple", "google"] | None = None
    native_verified_at: datetime | None = None
    native_valid_until: datetime | None = None
    offline_until: datetime | None = None
    offline_sync_version: int = 0
    active: bool
    plan_key: str = "macro_tracker_monthly"
    status: str = "inactive"
    source: str | None = None
    monthly_price_cents: int = 999
    stripe_configured: bool = False
    billing_management_available: bool = False
    external_subscription_active: bool = False
    current_period_end: datetime | None = None
    cancel_at_period_end: bool = False
    current_tier: Literal["none", "trial", "basic", "premium"] = "none"
    basic_active: bool = False
    basic_subscription_active: bool = False
    premium_active: bool = False
    trial_active: bool = False
    trial_ends_at: datetime | None = None
    trial_days_remaining: int = 0
    basic_trial_eligible: bool = True
    welcome_active: bool = False
    welcome_eligible: bool = False
    welcome_requires_verification: bool = False
    welcome_started_at: datetime | None = None
    welcome_ends_at: datetime | None = None
    welcome_days_remaining: int = 0
    welcome_no_card: bool = True
    basic_monthly_price_cents: int = 0
    premium_monthly_price_cents: int = 999
    basic_stripe_configured: bool = False
    premium_stripe_configured: bool = False
    plans: list[SubscriptionPlanStatus] = Field(default_factory=list)


class PremiumWaiverRequest(ApiModel):
    code: str = Field(min_length=3, max_length=80)


class SubscriptionCheckoutRequest(ApiModel):
    tier: Literal["basic", "premium"] = "premium"


class CouponRequest(PremiumWaiverRequest):
    tier: Literal["basic", "premium"] = "premium"


class CouponResult(ApiModel):
    message: str
    subscription: PremiumStatus | None = None
    checkout_url: str | None = None


class CheckoutSessionOut(ApiModel):
    checkout_url: str


class BillingPortalSessionOut(ApiModel):
    portal_url: str


class MacroTargetIn(ApiModel):
    daily_calories: int | None = Field(default=None, ge=0, le=20000)
    daily_protein_g: float | None = Field(default=None, ge=0, le=1000)
    daily_carbs_g: float | None = Field(default=None, ge=0, le=2000)
    daily_fat_g: float | None = Field(default=None, ge=0, le=1000)
    daily_sodium_mg: float | None = Field(default=None, ge=0, le=100000, allow_inf_nan=False)
    goal: str | None = Field(default=None, max_length=80)


class MacroTargetOut(MacroTargetIn):
    id: str | None = None


class MealMacroConfirmationIn(ApiModel):
    recipe_id: str | None = None
    weekly_plan_slot_id: str | None = None
    entry_name: str | None = Field(default=None, min_length=1, max_length=160)
    meal_label: str | None = Field(default=None, max_length=32)
    meal_date: date | None = None
    status: Literal["ate", "skipped"] = "ate"
    servings_consumed: float = Field(default=1, ge=0, le=20)
    calories: float | None = Field(default=None, ge=0, le=20000)
    protein_g: float | None = Field(default=None, ge=0, le=1000)
    carbs_g: float | None = Field(default=None, ge=0, le=2000)
    fat_g: float | None = Field(default=None, ge=0, le=1000)
    fiber_g: float | None = Field(default=None, ge=0, le=500)
    sodium_mg: float | None = Field(default=None, ge=0, le=100000, allow_inf_nan=False)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("meal_label")
    @classmethod
    def normalize_category(cls, value: str | None) -> str | None:
        return normalize_beverage_category(value) if value is not None else None


class MacroEntryUpdate(ApiModel):
    entry_name: str | None = Field(default=None, min_length=1, max_length=160)
    meal_label: str | None = Field(default=None, max_length=32)
    meal_date: date | None = None
    status: Literal["ate", "skipped"] | None = None
    servings_consumed: float | None = Field(default=None, ge=0, le=20)
    calories: float | None = Field(default=None, ge=0, le=20000)
    protein_g: float | None = Field(default=None, ge=0, le=1000)
    carbs_g: float | None = Field(default=None, ge=0, le=2000)
    fat_g: float | None = Field(default=None, ge=0, le=1000)
    fiber_g: float | None = Field(default=None, ge=0, le=500)
    sodium_mg: float | None = Field(default=None, ge=0, le=100000, allow_inf_nan=False)
    notes: str | None = Field(default=None, max_length=500)

    @field_validator("meal_label")
    @classmethod
    def normalize_category(cls, value: str | None) -> str | None:
        return normalize_beverage_category(value) if value is not None else None


class MealMacroConfirmationOut(ApiModel):
    calculator_id: str | None = None
    temporary_nutrition: bool = False
    nutrition_unavailable: bool = False
    revision: str
    id: str
    recipe_id: str | None
    recipe_name: str | None
    weekly_plan_slot_id: str | None
    entry_name: str | None
    meal_label: str | None
    meal_date: date
    status: str
    servings_consumed: float
    calories: float | None
    protein_g: float | None
    carbs_g: float | None
    fat_g: float | None
    fiber_g: float | None
    sodium_mg: float | None = None
    macro_source: str
    notes: str | None
    created_at: datetime


class MacroSummary(ApiModel):
    temporary_nutrition: bool = False
    nutrition_unavailable_count: int = 0
    sodium_unavailable_count: int = 0
    days: int
    start_date: date
    end_date: date
    active: bool
    targets: MacroTargetOut
    totals: dict[str, float]
    eaten_meals: int
    skipped_meals: int
    unmatched_meals: int
    recent_confirmations: list[MealMacroConfirmationOut]


class MacroDayTotal(ApiModel):
    nutrition_unavailable_count: int = 0
    sodium_unavailable_count: int = 0
    meal_date: date
    calories: float
    protein_g: float
    carbs_g: float
    fat_g: float
    fiber_g: float
    sodium_mg: float = 0
    eaten_meals: int
    skipped_meals: int
    entry_count: int


class MacroAnalytics(ApiModel):
    temporary_nutrition: bool = False
    nutrition_unavailable_count: int = 0
    sodium_unavailable_count: int = 0
    days: int
    start_date: date
    end_date: date
    totals: dict[str, float]
    averages: dict[str, float]
    targets: MacroTargetOut
    days_logged: int
    eaten_meals: int
    skipped_meals: int
    unmatched_meals: int
    daily_totals: list[MacroDayTotal]
    includes_empty_days: bool = True


class MacroExport(ApiModel):
    nutrition_references: list[dict[str, Any]] = Field(default_factory=list)
    exported_at: datetime
    export_format_version: str = "2026-09-07"
    days: int
    analytics: MacroAnalytics
    entries: list[MealMacroConfirmationOut]


class OnboardingUpdate(ApiModel):
    action: Literal["complete_onboarding", "complete_tutorial", "dismiss_tutorial"]
    tutorial_version: str = Field(default="2026-08-09", min_length=1, max_length=40)


class IngredientIn(ApiModel):
    original_text: str
    normalized_name: str | None = None
    quantity: float | None = None
    unit: str | None = None
    preparation_note: str | None = None
    is_optional: bool = False
    section: str | None = None
    sort_order: int = 0


class InstructionIn(ApiModel):
    step_number: int
    text: str
    section: str | None = None
    timer_minutes: int | None = None


class RecipeNutrition(ApiModel):
    calories: float | None = Field(default=None, ge=0, le=20000, allow_inf_nan=False)
    protein_g: float | None = Field(default=None, ge=0, le=1000, allow_inf_nan=False)
    carbs_g: float | None = Field(default=None, ge=0, le=2000, allow_inf_nan=False)
    fat_g: float | None = Field(default=None, ge=0, le=1000, allow_inf_nan=False)
    fiber_g: float | None = Field(default=None, ge=0, le=500, allow_inf_nan=False)
    sodium_mg: float | None = Field(default=None, ge=0, le=100000, allow_inf_nan=False)


def clean_tags(values: list[str]) -> list[str]:
    tags = list(dict.fromkeys(" ".join(tag.lower().split()) for tag in values if tag.strip()))
    if len(tags) > 50 or any(len(tag) > 80 or "," in tag or "\x00" in tag for tag in tags):
        raise ValueError("Use up to 50 separate tags, each 80 characters or less.")
    return tags


class RecipeTagBatch(ApiModel):
    recipe_ids: list[str] = Field(min_length=1, max_length=500)
    action: Literal["add", "remove"]
    tags: list[str] = Field(min_length=1, max_length=50)

    @field_validator("tags")
    @classmethod
    def nonempty_tags(cls, values: list[str]) -> list[str]:
        tags = clean_tags(values)
        if not tags:
            raise ValueError("Enter a tag.")
        return tags


class RecipeCreate(ApiModel):
    @field_validator("tags")
    @classmethod
    def validate_tags(cls, values: list[str]) -> list[str]:
        return clean_tags(values)

    calculator_source_id: str | None = Field(default=None, min_length=36, max_length=36)
    name: str = Field(min_length=2, max_length=240)
    description: str | None = None
    photo_url: str | None = None
    servings: int = Field(default=4, ge=1, le=30)
    prep_minutes: int | None = Field(default=None, ge=0, le=1440)
    cook_minutes: int | None = Field(default=None, ge=0, le=1440)
    total_minutes: int | None = Field(default=None, ge=0, le=1440)
    difficulty: str = "easy"
    tags: list[str] = Field(default_factory=list)
    cuisine: str | None = None
    meal_type: str = "dinner"
    source_type: str = "manual"
    source_url: str | None = None
    source_title: str | None = None
    ingredients: list[IngredientIn] = Field(default_factory=list)
    instructions: list[InstructionIn] = Field(default_factory=list)
    accept_placeholder_photo: bool = True
    nutrition: RecipeNutrition | None = None

    @field_validator("meal_type")
    @classmethod
    def normalize_category(cls, value: str) -> str:
        return normalize_beverage_category(value)

    @field_validator("name")
    @classmethod
    def require_title(cls, value: str) -> str:
        name = value.strip()
        if len(name) < 2:
            raise ValueError("Recipe name must contain at least two characters")
        return name

    @model_validator(mode="after")
    def aggregate_minutes(self) -> RecipeCreate:
        if self.prep_minutes is not None or self.cook_minutes is not None:
            total = (self.prep_minutes or 0) + (self.cook_minutes or 0)
            if total > 1440:
                raise ValueError("Prep and cook time together cannot exceed 1440 minutes")
            self.total_minutes = total
        return self


class RecipeOut(ApiModel):
    second_chance: bool = False
    weekly_group_likes: int = 0
    calculator_id: str | None = None
    id: str
    name: str
    description: str | None
    photo_url: str | None
    photo_credit: PhotoCredit | None = None
    servings: int
    prep_minutes: int | None
    cook_minutes: int | None
    total_minutes: int | None
    difficulty: str
    cuisine: str | None
    meal_type: str
    source_type: str
    source_url: str | None
    source_title: str | None
    validation_status: str
    validation_warnings: list[str]
    duplicate_status: str
    image_status: str
    created_at: datetime
    updated_at: datetime
    ingredients: list[IngredientIn] = Field(default_factory=list)
    instructions: list[InstructionIn] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    is_favorite: bool = False
    is_hidden: bool = False
    is_archived: bool = False
    can_edit: bool = False
    nutrition: RecipeNutrition | None = None
    last_selected_date: date | None = None
    feedback_ignored: bool = False
    feedback_completed: bool = False


class RecipeFeedbackPreference(ApiModel):
    ignored: bool


class RecipeFeedbackBatch(ApiModel):
    recipe_ids: list[str] = Field(min_length=1, max_length=100)
    action: Literal["complete", "ignore", "review"]


class SwipeRequest(ApiModel):
    household_id: str | None = None
    recipe_id: str
    action: Literal["add", "skip", "favorite", "hide"]
    session_id: str = Field(min_length=1, max_length=36)
    request_id: str | None = Field(default=None, min_length=1, max_length=64)


class WeeklySlotIn(ApiModel):
    slot_date: date | None = None
    slot_type: Literal["meal", "leftovers", "dining_out", "flexible"] = "meal"
    recipe_id: str | None = None
    servings: int = Field(default=4, ge=1, le=30)
    is_locked: bool = False
    sort_order: int = 0


class WeeklySlotUpdate(ApiModel):
    slot_date: date | None = None
    slot_type: Literal["meal", "leftovers", "dining_out", "flexible"] | None = None
    recipe_id: str | None = None
    servings: int | None = Field(default=None, ge=1, le=30)
    is_locked: bool | None = None
    sort_order: int | None = None


class WeeklySlotCreate(ApiModel):
    slot_date: date | None = None
    recipe_id: str = Field(min_length=1, max_length=36)
    servings: int | None = Field(default=None, ge=1, le=30)


class WeeklyPlanOut(ApiModel):
    id: str
    week_start: date
    meal_target: int
    slots: list[dict[str, Any]]


class WeeklyPlanReorder(ApiModel):
    ordered_slot_ids: list[str] = Field(min_length=1, max_length=1000)


class WeeklyPlanReset(ApiModel):
    slot_date: date | None = None


GroceryRetailer = Literal["walmart", "publix", "kroger", "instacart", "aldi"]
GroceryCategory = Literal[
    "produce", "protein", "dairy", "grains", "pantry", "frozen", "beverages", "household"
]


class GroceryPreferences(ApiModel):
    view: Literal["category", "store", "recipe"] | None = None
    stores: dict[GroceryCategory, GroceryRetailer] | None = None
    item: str | None = Field(default=None, min_length=1, max_length=180)
    category: GroceryCategory | None = None


class ProfileUpdate(ApiModel):
    household_size: int = Field(default=2, ge=1, le=20)
    weekly_meal_target: int = Field(default=5, ge=1, le=14)
    max_cook_minutes: int | None = None
    difficulty_preference: str | None = None
    dietary_preferences: list[str] = Field(default_factory=list)
    allergens: list[str] = Field(default_factory=list)
    disliked_ingredients: list[str] = Field(default_factory=list)
    favorite_proteins: list[str] = Field(default_factory=list)
    budget_preference: str | None = None
    walmart_zip: str | None = None
    preferred_grocery_retailer: GroceryRetailer = "walmart"
    notification_preferences: dict[str, Any] = Field(default_factory=dict)

    @field_validator("notification_preferences")
    @classmethod
    def validate_recipe_difficulties(cls, value: dict[str, Any]) -> dict[str, Any]:
        if "recipe_difficulties" not in value:
            return value
        labels = value["recipe_difficulties"]
        if not isinstance(labels, list) or len(labels) > 10:
            raise ValueError("Use up to 10 custom difficulty levels.")
        clean: list[str] = []
        for label in labels:
            if not isinstance(label, str) or not 1 <= len(label.strip()) <= 32:
                raise ValueError("Difficulty levels must be 1-32 characters.")
            label = label.strip()
            if label.casefold() in {"easy", "medium", "moderate", "hard"} or label.casefold() in {
                item.casefold() for item in clean
            }:
                raise ValueError("Difficulty levels must be unique.")
            clean.append(label)
        return {**value, "recipe_difficulties": clean}


class PantryCoverageIn(ApiModel):
    coverage_mode: Literal["legacy", "enough", "quantity"] = "legacy"
    quantity: float | None = Field(default=None, ge=0, le=999999, allow_inf_nan=False)
    unit: str | None = Field(default=None, max_length=32)


class PantryItemIn(PantryCoverageIn):
    normalized_name: str = Field(min_length=1, max_length=180)
    category: str = "pantry"


class GroceryManualItemIn(ApiModel):
    display_name: str = Field(min_length=1, max_length=180)
    quantity: float | None = Field(default=None, ge=0, le=9999)
    unit: str | None = Field(default=None, max_length=32)
    category: str = Field(default="household", max_length=80)
    notes: str | None = Field(default=None, max_length=500)


class GroceryItemOut(ApiModel):
    id: str
    normalized_name: str
    display_name: str
    quantity: float | None
    unit: str | None
    category: str
    is_checked: bool
    walmart_search_url: str | None
    retailer_name: str
    retailer_display_name: str
    retailer_search_url: str | None
    match_status: str
    notes: str | None


class ImportMappingRequest(ApiModel):
    mapping: dict[str, str | None]
    accept_missing_photo: bool = False
    save_template_name: str | None = None


class UrlIngestRequest(ApiModel):
    urls: list[HttpUrl] = Field(min_length=1, max_length=5)


class UrlApprovalRequest(ApiModel):
    accept_placeholder_photo: bool = False
    edits: RecipeCreate | None = None


class ProfileIdentityUpdate(ApiModel):
    display_name: str = Field(default="", max_length=100)


class HouseholdOwnerOut(ApiModel):
    id: str
    email: str
    name: str | None = None


GroceryAccess = Literal["none", "view", "edit"]


class GroupPermissions(ApiModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    admin_grocery: GroceryAccess = "edit"
    member_grocery: GroceryAccess = "none"
    admin_planning: bool = False
    admin_workouts: bool = False
    admin_manage_members: bool = False
    member_share_recipes: bool = False
    member_share_workouts: bool = False


class GroupRoleChange(ApiModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["member", "admin"]


class HouseholdOut(ApiModel):
    permissions: GroupPermissions = Field(default_factory=GroupPermissions)
    grocery_access: GroceryAccess = "none"
    sharing_scope: Literal["both", "workouts", "nutrition"] = "both"
    id: str
    name: str
    is_personal: bool = False
    is_workout_current: bool = False
    is_default: bool = False
    owner: HouseholdOwnerOut | None = None
    invite_code: str
    allergen_filter_mode: Literal["off", "warn", "block"] = "warn"
    dislike_filter_mode: Literal["off", "warn", "block"] = "warn"
    current_user_role: str
    members: list[dict[str, str]]


class HouseholdJoinRequest(ApiModel):
    select_for_workouts: bool = False
    invite_code: str = Field(min_length=4, max_length=16)


class HouseholdCreate(ApiModel):
    select_for_workouts: bool = False
    sharing_scope: Literal["both", "workouts", "nutrition"] = "both"
    name: str = Field(min_length=1, max_length=120)


class HouseholdRecipeRequest(ApiModel):
    recipe_id: str = Field(min_length=1, max_length=36)


class HouseholdRecipeOptionOut(ApiModel):
    recipe: RecipeOut
    is_shared: bool


class HouseholdRecipeOptionsOut(ApiModel):
    items: list[HouseholdRecipeOptionOut]
    total: int
    shared_count: int


class HouseholdRecipeShareRequest(ApiModel):
    recipe_ids: list[str] = Field(default_factory=list, max_length=500)
    select_all: bool = False
    excluded_recipe_ids: list[str] = Field(default_factory=list, max_length=500)
    q: str = Field(default="", max_length=200)

    @model_validator(mode="after")
    def require_selection(self) -> HouseholdRecipeShareRequest:
        if self.select_all:
            if self.recipe_ids:
                raise ValueError("Choose recipe IDs or select all, not both")
        elif not self.recipe_ids or self.excluded_recipe_ids or self.q:
            raise ValueError("Choose recipes to share")
        if any(
            not value.strip() or len(value) > 36
            for value in [*self.recipe_ids, *self.excluded_recipe_ids]
        ):
            raise ValueError("Invalid recipe ID")
        return self


class HouseholdRecipeShareOut(ApiModel):
    shared_count: int
    already_shared_count: int
    recipe_count: int


class HouseholdSettingsUpdate(ApiModel):
    allergen_filter_mode: Literal["off", "warn", "block"]
    dislike_filter_mode: Literal["off", "warn", "block"]


class HouseholdOwnerTransferRequest(ApiModel):
    user_id: str = Field(min_length=1, max_length=36)


class HouseholdVoteOptionOut(ApiModel):
    recipe: RecipeOut
    is_blocked: bool
    warning_labels: list[str] = Field(default_factory=list)
    blocked_labels: list[str] = Field(default_factory=list)
    safety_notes: list[str] = Field(default_factory=list)


class VoteRequest(ApiModel):
    recipe_id: str
    vote: Literal["yes", "no", "maybe"] = "yes"
