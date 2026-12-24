import { UserProfile } from "@/services/types";

export type GroceryView = "category" | "store" | "recipe";
export type Retailer = UserProfile["preferred_grocery_retailer"];
export const retailers: { value: Retailer; label: string }[] = [
  { value: "aldi", label: "ALDI" }, { value: "walmart", label: "Walmart" },
  { value: "publix", label: "Publix" }, { value: "kroger", label: "Kroger" },
  { value: "instacart", label: "Instacart" }
];
export const categories = [
  { value: "produce", label: "Produce" }, { value: "protein", label: "Protein" },
  { value: "dairy", label: "Dairy & eggs" }, { value: "grains", label: "Dry goods" },
  { value: "pantry", label: "Pantry" }, { value: "frozen", label: "Frozen" },
  { value: "beverages", label: "Beverages" }, { value: "household", label: "Household" }
];
export type Organization = { view?: GroceryView; stores?: Record<string, Retailer> };

export function shoppingSections<T extends { category: string; retailer_display_name?: string }>(
  items: T[], view: Exclude<GroceryView, "recipe">, fallback = "Walmart"
) {
  const rows = new Map<string, T[]>();
  for (const item of items) {
    const key = view === "store" ? item.retailer_display_name ?? fallback : item.category;
    if (!rows.has(key)) rows.set(key, []);
    rows.get(key)!.push(item);
  }
  return Array.from(rows, ([key, items]) => ({
    recipe_id: view + ":" + key,
    recipe_name: view === "store" ? key : categories.find(row => row.value === key)?.label ?? key,
    items
  })).sort((a, b) => a.recipe_name.localeCompare(b.recipe_name));
}
