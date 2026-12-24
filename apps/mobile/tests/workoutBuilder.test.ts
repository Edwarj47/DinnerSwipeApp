import { flattenBlocks, moved, readBlocks, starter, summarizeStep } from "@/features/workouts/builder";
import catalog from "@/features/workouts/exercises.json";
import { exerciseMatches } from "@/features/workouts/exerciseCatalog";
import { WorkoutExercise } from "@/features/workouts/types";
import { shoppingSections } from "@/features/grocery/organization";

test("repeat blocks round-trip through flat exercise indexes and stay distinct when duplicated", () => {
  const blocks = starter("Strength Training");
  expect(() => flattenBlocks(blocks)).toThrow(/exercise/);
  const set = blocks[1];
  set.steps[0] = { ...set.steps[0], name: "Squat", notes: "Pause", weight: 15, weight_unit: "lb" };
  const rows = flattenBlocks([blocks[0], set, set]);
  expect(rows.map(row => row.repeat_group)).toEqual([undefined, 2, 2, 3, 3]);
  expect(rows[1]).toMatchObject({ sets: 3, name: "Squat", reps: "10", notes: "Pause" });
  expect(readBlocks(rows)).toEqual([blocks[0], set, set]);
  expect(moved(set.steps, 0, 1)[0].name).toBe("Rest");
  expect(set.steps[0].name).toBe("Squat");
  expect(() => flattenBlocks([{ ...set, repeat: "" }])).toThrow(/sets/);
  expect(() => flattenBlocks(Array(26).fill(set))).toThrow(/50/);
});

test("legacy exercises with identical sets, reps and duration are not grouped or changed", () => {
  const steps: WorkoutExercise[] = [{ name: "Push-up", sets: 3, reps: "8-10", duration_seconds: 45 }, { name: "Row", sets: 3 }];
  expect(readBlocks(steps)).toHaveLength(2);
  expect(flattenBlocks(readBlocks(steps))).toEqual(steps);
  expect(summarizeStep(steps[0])).toBe("3 sets / 8-10 reps / 45 sec");
});

test("muscle and equipment filters intersect with search", () => {
  expect(exerciseMatches("press bench", "Chest", "Barbell").map(row => row.name)).toContain("Barbell Bench Press");
  expect(exerciseMatches("bench press", "Legs", "Barbell")).toHaveLength(0);
  expect(exerciseMatches("pushup", "Chest", "Bodyweight")[0].name).toBe("Push-up");
});

test("the offline picker includes every reference row, standalone categories and existing extras once", () => {
  const rows = exerciseMatches("", "", "");
  expect(catalog).toHaveLength(1553);
  expect(rows).toHaveLength(1601);
  expect(new Set(rows.map(row => row.key)).size).toBe(rows.length);
  const names = new Set(rows.map(row => row.name));
  expect(catalog.filter(row => !names.has(row.name))).toEqual([]);
  expect(rows.every(row => row.name.trim() === row.name && row.name.length > 0 && row.name.length <= 160)).toBe(true);
  expect([...names]).toEqual(expect.arrayContaining(["Banded Exercises", "Warm-up", "Sled Pull",
    "Burpee Broad Jump", "Cross-country Ski Machine", "Pilates Hundred", "Swimming"]));
});

test("category-specific variants and equipment combinations stay distinct", () => {
  expect(exerciseMatches("push up", "Chest", "Suspension trainer").map(row => row.name)).toContain("Suspension Push-up");
  expect(exerciseMatches("push up", "Chest", "Resistance band").map(row => row.name)).toContain("Banded Push-ups");
  expect(exerciseMatches("push up", "Chest", "Bodyweight").map(row => row.name)).not.toContain("Banded Push-ups");
  expect(exerciseMatches("press bench", "Chest", "Bench").map(row => row.name)).toContain("Barbell Bench Press");
  expect(exerciseMatches("squat zercher", "Glutes", "Barbell").map(row => row.name)).toEqual(["Zercher Squat"]);
  expect(exerciseMatches("zercher", "Legs", "Sandbag").map(row => row.name)).toContain("Sandbag Zercher Squat");
  expect(exerciseMatches("plie squat", "", "")[0].name).toBe("Pli\u00e9 Squat");
});

test("store and aisle views preserve each canonical row and independent units", () => {
  const items = [
    { category: "produce", retailer_display_name: "ALDI", id: "onion" },
    { category: "grains", retailer_display_name: "Walmart", id: "rice-kg" },
    { category: "grains", retailer_display_name: "Walmart", id: "rice-cups" }
  ];
  expect(shoppingSections(items, "category").map(s => s.recipe_name)).toEqual(["Dry goods", "Produce"]);
  expect(shoppingSections(items, "store").map(s => [s.recipe_name, s.items.length])).toEqual([["ALDI", 1], ["Walmart", 2]]);
});
