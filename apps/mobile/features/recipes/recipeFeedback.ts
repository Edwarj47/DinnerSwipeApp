import { Recipe } from "@/services/types";

export function hasRecipeFeedback(recipe: Recipe) {
  return Boolean((recipe.validation_status && recipe.validation_status !== "approved")
    || recipe.validation_warnings?.length
    || (recipe.duplicate_status && recipe.duplicate_status !== "new")
    || ["requires_review", "missing", "rejected"].includes(recipe.image_status));
}

export function recipeFinishingTouches(recipe: Recipe) {
  const suggestions: Record<string, string> = {
    "Ingredients not added": "Add ingredients",
    "Instructions not added": "Add preparation steps",
    "Photo missing; placeholder accepted": "Add a recipe photo",
    "Missing photo": "Add a recipe photo",
    "Missing timing information": "Add prep or cook time",
    "Missing servings": "Set the serving count"
  };
  const messages = (recipe.validation_warnings ?? []).map(warning => suggestions[warning] ?? warning);
  if (recipe.duplicate_status && recipe.duplicate_status !== "new") messages.push("Review the possible duplicate");
  if (recipe.image_status === "missing") messages.push("Add a recipe photo");
  if (recipe.image_status === "requires_review") messages.push("Review the recipe photo");
  if (recipe.image_status === "rejected") messages.push("Choose a different recipe photo");
  if (!messages.length && hasRecipeFeedback(recipe)) messages.push("Review the recipe details");
  return [...new Set(messages)];
}
