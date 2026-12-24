import type { PhotoCredit } from "./photoCredit";

export type Ingredient = {
  original_text: string;
  normalized_name: string;
  quantity?: number | null;
  unit?: string | null;
  preparation_note?: string | null;
  is_optional?: boolean;
  section?: string | null;
  sort_order?: number;
};

export type Instruction = {
  step_number: number;
  text: string;
  section?: string | null;
  timer_minutes?: number | null;
};

export type RecipeNutrition = {
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  sodium_mg?: number | null;
};

export type CouponResult = { message: string; subscription?: PremiumStatus | null; checkout_url?: string | null };

export type Recipe = {
  second_chance?: boolean;
  weekly_group_likes?: number;
  calculator_id?: string | null;
  id: string;
  name: string;
  description?: string | null;
  photo_url?: string | null;
  photo_credit?: PhotoCredit | null;
  servings: number;
  prep_minutes?: number | null;
  cook_minutes?: number | null;
  total_minutes?: number | null;
  difficulty: string;
  cuisine?: string | null;
  meal_type: string;
  source_type: string;
  source_url?: string | null;
  source_title?: string | null;
  validation_status: string;
  validation_warnings: string[];
  duplicate_status: string;
  image_status: string;
  ingredients: Ingredient[];
  instructions: Instruction[];
  tags: string[];
  is_favorite: boolean;
  is_hidden: boolean;
  is_archived?: boolean;
  can_edit?: boolean;
  nutrition?: RecipeNutrition | null;
  last_selected_date?: string | null;
  feedback_ignored?: boolean;
  feedback_completed?: boolean;
};

export type GroceryAccess = "none" | "view" | "edit";
export type GroupPermissions = {
  admin_grocery: GroceryAccess;
  member_grocery: GroceryAccess;
  admin_planning: boolean;
  admin_workouts: boolean;
  admin_manage_members: boolean;
  member_share_recipes: boolean;
  member_share_workouts: boolean;
};

export type Household = {
  permissions?: GroupPermissions;
  grocery_access?: GroceryAccess;
  id: string;
  name: string;
  is_personal: boolean;
  sharing_scope?: "both" | "workouts" | "nutrition";
  is_workout_current?: boolean;
  is_default?: boolean;
  owner?: { id: string; email: string; name: string | null } | null;
  invite_code: string;
  allergen_filter_mode: SafetyFilterMode;
  dislike_filter_mode: SafetyFilterMode;
  current_user_role: string;
  members: { id: string; email: string; role: string }[];
};

export type SafetyFilterMode = "off" | "warn" | "block";

export type GroupRecipeOption = { recipe: Recipe; is_shared: boolean };
export type GroupRecipeOptions = { items: GroupRecipeOption[]; total: number; shared_count: number };
export type GroupRecipeShareResult = { shared_count: number; already_shared_count: number; recipe_count: number };

export type VoteOption = {
  recipe: Recipe;
  is_blocked: boolean;
  warning_labels: string[];
  blocked_labels: string[];
  safety_notes: string[];
};

export type VoteSummary = {
  weekly_plan_id: string;
  total_members: number;
  can_view_voters: boolean;
  top_match: VoteResult | null;
  votes: VoteResult[];
};

export type VoteResult = {
  recipe_id: string;
  recipe_name: string;
  yes: number;
  maybe: number;
  no: number;
  score: number;
  total_votes: number;
  majority_vote: "yes" | "maybe" | "no" | "tied";
  percentages: Partial<Record<"yes" | "maybe" | "no", number>>;
  voters?: { email: string; vote: "yes" | "maybe" | "no" }[];
};

export type WeeklyPlanningSettings = {
  mode: "manual" | "automatic";
  reset_day: number;
  notify: boolean;
  time_zone: string;
  time_zone_configured?: boolean;
};

export type UserProfile = {
  appearance_preferences?: import("./appearancePalette").AppearancePreferences;
  email: string;
  display_name?: string | null;
  household_size: number;
  weekly_meal_target: number;
  max_cook_minutes: number | null;
  difficulty_preference: string | null;
  dietary_preferences: string[];
  allergens: string[];
  disliked_ingredients: string[];
  favorite_proteins: string[];
  budget_preference: string | null;
  walmart_zip: string | null;
  preferred_grocery_retailer: "walmart" | "publix" | "kroger" | "instacart" | "aldi";
  notification_preferences: Record<string, unknown>;
  discover_preferences?: { categories: string[] };
  experience_preferences?: { mode: "nutrition" | "workouts"; weight_unit: "kg" | "lb" };
  weekly_planning?: WeeklyPlanningSettings;
  onboarding_completed_at?: string | null;
  tutorial_completed_at?: string | null;
  tutorial_dismissed_at?: string | null;
  tutorial_version_seen?: string | null;
};

export type SubscriptionTier = "basic" | "premium";

export type SubscriptionPlanStatus = {
  tier: SubscriptionTier;
  plan_key: string;
  display_name: string;
  description: string;
  monthly_price_cents: number;
  stripe_configured: boolean;
  active: boolean;
};

export type PremiumStatus = {
  native_provider?: "apple" | "google" | null;
  native_verified_at?: string | null;
  native_valid_until?: string | null;
  offline_until?: string | null;
  offline_sync_version?: number;
  active: boolean;
  plan_key: string;
  status: string;
  source?: string | null;
  monthly_price_cents: number;
  stripe_configured: boolean;
  billing_management_available: boolean;
  external_subscription_active?: boolean;
  current_period_end?: string | null;
  cancel_at_period_end: boolean;
  current_tier: "none" | "trial" | "basic" | "premium";
  basic_active: boolean;
  basic_subscription_active: boolean;
  premium_active: boolean;
  trial_active: boolean;
  trial_ends_at?: string | null;
  trial_days_remaining: number;
  basic_trial_eligible?: boolean;
  welcome_active?: boolean;
  welcome_eligible?: boolean;
  welcome_requires_verification?: boolean;
  welcome_started_at?: string | null;
  welcome_ends_at?: string | null;
  welcome_days_remaining?: number;
  welcome_no_card?: boolean;
  basic_monthly_price_cents: number;
  premium_monthly_price_cents: number;
  basic_stripe_configured: boolean;
  premium_stripe_configured: boolean;
  plans: SubscriptionPlanStatus[];
};

export type MacroTarget = {
  id?: string | null;
  daily_calories?: number | null;
  daily_protein_g?: number | null;
  daily_carbs_g?: number | null;
  daily_fat_g?: number | null;
  daily_sodium_mg?: number | null;
  goal?: string | null;
};

export type MacroConfirmation = {
  calculator_id?: string | null;
  temporary_nutrition?: boolean;
  nutrition_unavailable?: boolean;
  revision?: string;
  id: string;
  recipe_id?: string | null;
  recipe_name?: string | null;
  weekly_plan_slot_id?: string | null;
  entry_name?: string | null;
  meal_label?: string | null;
  meal_date: string;
  status: "ate" | "skipped";
  servings_consumed: number;
  calories?: number | null;
  protein_g?: number | null;
  carbs_g?: number | null;
  fat_g?: number | null;
  fiber_g?: number | null;
  sodium_mg?: number | null;
  macro_source: string;
  notes?: string | null;
  created_at: string;
};

export type MacroSummary = {
  temporary_nutrition?: boolean;
  nutrition_unavailable_count?: number;
  sodium_unavailable_count?: number;
  days: number;
  start_date: string;
  end_date: string;
  active: boolean;
  targets: MacroTarget;
  totals: Record<"calories" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g", number> & { sodium_mg?: number };
  eaten_meals: number;
  skipped_meals: number;
  unmatched_meals: number;
  recent_confirmations: MacroConfirmation[];
};

export type MacroDayTotal = {
  nutrition_unavailable_count?: number;
  sodium_unavailable_count?: number;
  meal_date: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sodium_mg?: number;
  eaten_meals: number;
  skipped_meals: number;
  entry_count: number;
};

export type MacroAnalytics = {
  temporary_nutrition?: boolean;
  nutrition_unavailable_count?: number;
  sodium_unavailable_count?: number;
  days: number;
  start_date: string;
  end_date: string;
  totals: Record<"calories" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g", number> & { sodium_mg?: number };
  averages: Record<"calories" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g", number> & { sodium_mg?: number };
  targets: MacroTarget;
  days_logged: number;
  eaten_meals: number;
  skipped_meals: number;
  unmatched_meals: number;
  daily_totals: MacroDayTotal[];
  includes_empty_days?: boolean;
};

export type MacroExport = {
  exported_at: string;
  export_format_version: string;
  days: number;
  analytics: MacroAnalytics;
  entries: MacroConfirmation[];
};

export type WeeklyPlan = {
  household_id?: string | null;
  id: string;
  week_start: string;
  reset_cycle?: string | null;
  meal_target: number;
  slots: {
    id: string;
    slot_date: string | null;
    slot_type: "meal" | "leftovers" | "dining_out" | "flexible";
    recipe_id: string | null;
    recipe_name: string | null;
    recipe_photo_url?: string | null;
    recipe_total_minutes?: number | null;
    recipe_difficulty?: string | null;
    servings: number;
    is_locked: boolean;
    sort_order: number;
  }[];
};

export type WeeklyPlanHistory = Omit<WeeklyPlan, "id"> & { id: string | null; read_only: true };
