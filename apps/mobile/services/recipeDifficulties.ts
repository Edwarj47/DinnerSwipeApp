import { UserProfile } from "./types";
import { formatDifficulty } from "@/features/recipes/recipeDisplay";

export const DEFAULT_DIFFICULTIES = ["easy", "medium", "hard"];
export const CUSTOM_DIFFICULTY = "__custom__";
export function customDifficulties(profile?: Pick<UserProfile, "notification_preferences">) {
  const stored = profile?.notification_preferences?.recipe_difficulties;
  return Array.isArray(stored) ? stored.filter((value): value is string => typeof value === "string" && Boolean(value.trim())).slice(0, 10) : [];
}

export function difficultyOptions(profile?: Pick<UserProfile, "notification_preferences">) {
  const values = [...DEFAULT_DIFFICULTIES, ...customDifficulties(profile)]
    .filter(value => value !== CUSTOM_DIFFICULTY && value.toLowerCase() !== "custom");
  return [...new Set(values)].map(value => ({ value, label: formatDifficulty(value) }))
    .concat({ value: CUSTOM_DIFFICULTY, label: "Custom" });
}
