import { normalizeRecipeCategory } from "@/services/mealCategories";
import { Recipe } from "@/services/types";

export function recipeCardMetadata(recipe: Pick<Recipe, "total_minutes" | "prep_minutes" | "difficulty" | "meal_type">) {
  return [
    recipe.total_minutes != null ? `${recipe.total_minutes} min` : null,
    recipe.prep_minutes != null ? `prep ${recipe.prep_minutes} min` : null,
    formatDifficulty(recipe.difficulty), formatMealType(recipe.meal_type)
  ].filter(value => value != null).join(" • ");
}

export function formatSourceType(value: string | null | undefined) {
  switch ((value ?? "").toLowerCase()) {
    case "manual":
      return "Added by you";
    case "csv":
    case "xlsx":
      return "Spreadsheet";
    case "url_structured_data":
    case "url_html":
      return "Web recipe";
    case "onenote":
      return "OneNote";
    case "ai_generated":
      return "AI draft";
    case "ai_assisted":
      return "AI assisted";
    case "migrated":
      return "Imported";
    default:
      return prettify(value, "Recipe");
  }
}

export function formatDifficulty(value: string | null | undefined) {
  switch ((value ?? "").toLowerCase()) {
    case "easy":
      return "Easy";
    case "medium":
    case "moderate":
      return "Medium";
    case "hard":
      return "Hard";
    case "requires_review":
    case "missing":
    case "rejected":
      return "Not set";
    default:
      return prettify(value, "Not set");
  }
}

export function formatMealType(value: string | null | undefined) {
  if (normalizeRecipeCategory(value) === "beverage") return "Beverages";
  return prettify(value, "Dinner");
}

export function formatCandidateStatus(value: string | null | undefined) {
  switch ((value ?? "").toLowerCase()) {
    case "requires_review":
      return "Needs review";
    case "approved":
      return "Approved";
    case "recycled":
    case "rejected":
      return "Recycle bin";
    case "blocked":
      return "Blocked";
    default:
      return prettify(value, "Draft");
  }
}

function prettify(value: string | null | undefined, fallback: string) {
  const clean = (value ?? "").replaceAll("_", " ").trim();
  if (!clean) return fallback;
  return clean.replace(/\b\w/g, (letter) => letter.toUpperCase());
}
