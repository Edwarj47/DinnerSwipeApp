import {
  formatCandidateStatus,
  formatDifficulty,
  formatSourceType,
  recipeCardMetadata
} from "@/features/recipes/recipeDisplay";

test("hides internal recipe source and status values from display text", () => {
  expect(formatSourceType("url_structured_data")).toBe("Web recipe");
  expect(formatSourceType("url_html")).toBe("Web recipe");
  expect(formatDifficulty("requires_review")).toBe("Not set");
  expect(formatCandidateStatus("recycled")).toBe("Recycle bin");
});

test("Discover omits missing recipe times and separators but retains provided zero-minute times", () => {
  const base = { meal_type: "lunch", difficulty: "easy", total_minutes: null, prep_minutes: null };
  expect(recipeCardMetadata(base)).toBe("Easy • Lunch");
  expect(recipeCardMetadata({ ...base, prep_minutes: 5 })).toBe("prep 5 min • Easy • Lunch");
  expect(recipeCardMetadata({ ...base, total_minutes: 20 })).toBe("20 min • Easy • Lunch");
  expect(recipeCardMetadata({ ...base, prep_minutes: 0, total_minutes: 0 })).toBe("0 min • prep 0 min • Easy • Lunch");
});
