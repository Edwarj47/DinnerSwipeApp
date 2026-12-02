import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { useState } from "react";
import { MacroTargetSettings } from "@/features/premium/MacroTargetSettings";
import { SodiumTotal } from "@/features/premium/SodiumTotal";
import { trendBuckets } from "@/features/premium/analytics";
import { calculationItems, calculationTotal, servingNutrition } from "@/features/premium/calculator";
import { NutritionFields } from "@/features/recipes/NutritionFields";
import { nutritionInputs, parseNutrition, scaleNutritionInputs } from "@/features/recipes/recipeNutrition";
import { apiFetch } from "@/services/api";
import { macroAfter } from "@/services/offlineStore";
import { expireNutrition } from "@/services/temporaryNutrition";
import { MacroDayTotal } from "@/services/types";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("@/services/api", () => ({ apiFetch: jest.fn() }));
const request = jest.mocked(apiFetch);
beforeEach(() => request.mockReset());

function mount(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  const screen = render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  return { ...screen, close: () => { screen.unmount(); client.clear(); } };
}

test("sodium remains milligrams when all nutrient weights use ounces", async () => {
  request.mockResolvedValue({ notification_preferences: { protein_unit: "oz", carbs_unit: "oz", fat_unit: "oz", fiber_unit: "oz" } });
  function Form() {
    const [value, setValue] = useState(nutritionInputs({ sodium_mg: 450 }));
    return <NutritionFields value={value} onChange={setValue} />;
  }
  const screen = mount(<Form />);
  try {
    await screen.findByLabelText("Protein (oz)");
    const input = screen.getByLabelText("Sodium (mg)");
    expect(input.props.value).toBe("450");
    fireEvent.changeText(input, "0");
    expect(screen.getByLabelText("Sodium (mg)").props.value).toBe("0");
    expect(screen.queryByLabelText("Sodium (oz)")).toBeNull();
    expect(parseNutrition(scaleNutritionInputs(nutritionInputs({ sodium_mg: 450 }), 2)).sodium_mg).toBe(900);
    expect(parseNutrition(nutritionInputs({ sodium_mg: 450 }), 3).sodium_mg).toBe(150);
    expect(parseNutrition(nutritionInputs()).sodium_mg).toBeNull();
  } finally { screen.close(); }
});

test("database sodium uses the provided serving, respects unknowns, and is excluded from persisted references", () => {
  const values = servingNutrition({ sodium: "180", calories: "100" });
  const row = { key: "food", source: "fatsecret" as const, name: "Soup", food_id: "42", serving_id: "7", portions: 1.5, values };
  expect(calculationTotal([row]).sodium_mg).toBe(270);
  expect(servingNutrition({ sodium: "0" }).sodium_mg).toBe(0);
  expect(servingNutrition({ sodium: "NaN" }).sodium_mg).toBeNull();
  expect(calculationTotal([row, { ...row, values: servingNutrition({}) }]).sodium_mg).toBeNull();
  expect(calculationTotal([{ ...row, expires: 1 }], 2).sodium_mg).toBeNull();
  expect(calculationItems([row])[0]).toEqual({ source: "fatsecret", name: "Soup", food_id: "42", serving_id: "7", portions: 1.5 });
});

test.each([
  { value: 0, consumed: 0, missingEntries: 0, expected: "0 mg" },
  { value: 0, consumed: 1, missingEntries: 0, expected: "0 mg" },
  { value: 0, consumed: 2, missingEntries: 2, expected: "-" },
  { value: 400, consumed: 2, missingEntries: 1, expected: "400 mg" },
  { value: undefined, consumed: 2, missingEntries: undefined, expected: "-" }
])("sodium completeness is explicit: %j", ({ expected, ...props }) => {
  const screen = mount(<SodiumTotal {...props} limit={1500} />);
  try {
    expect(screen.getByLabelText("Sodium total").props.children).toBe(expected);
    if (props.missingEntries || props.value == null) {
      expect(screen.getByText(/Totals are incomplete/)).toBeTruthy();
      expect(screen.queryByText(/remaining/)).toBeNull();
    } else expect(screen.queryByText(/Totals are incomplete/)).toBeNull();
  } finally { screen.close(); }
});

test("a complete day shows remaining or excess sodium against the user's chosen limit", () => {
  const screen = mount(<SodiumTotal value={1750} consumed={1} missingEntries={0} limit={1500} />);
  try { expect(screen.getByText("Daily limit: 1500 mg - 250 mg over")).toBeTruthy(); }
  finally { screen.close(); }
});

test("decimal addition does not create a false over-limit warning", () => {
  const screen = mount(<SodiumTotal value={0.1 + 0.2} consumed={2} missingEntries={0} limit={0.3} />);
  try { expect(screen.getByText("Daily limit: 0.3 mg - 0 mg remaining")).toBeTruthy(); }
  finally { screen.close(); }
});

test("daily sodium limit loads and saves as mg without a clinical default", async () => {
  let targets = { daily_calories: 2000, daily_sodium_mg: null as number | null };
  request.mockImplementation(async (path, init) => {
    if (path === "/api/v1/profile") return { notification_preferences: { protein_unit: "oz" } };
    if (init?.method === "PUT") targets = { ...targets, ...JSON.parse(String(init.body)) };
    return targets;
  });
  const screen = mount(<MacroTargetSettings />);
  try {
    await screen.findByText("Protein (oz)");
    await waitFor(() => expect(screen.getByLabelText("Daily calories target").props.value).toBe("2000"));
    expect(screen.getByLabelText("Daily sodium limit (mg)").props.value).toBe("");
    fireEvent.changeText(screen.getByLabelText("Daily sodium limit (mg)"), "1500");
    fireEvent.press(screen.getByLabelText("Save targets"));
    await screen.findByText("Macro targets saved.");
    expect(targets.daily_sodium_mg).toBe(1500);
    expect(targets.daily_calories).toBe(2000);
  } finally { screen.close(); }
});

test("offline portion changes scale sodium and expiry does not mark empty/skipped days as missing meals", () => {
  const scaled = macroAfter({ operation_id: "edit", kind: "macro_update", label: "Soup", target_id: "entry", revision: "v1", values: { servings_consumed: 2 },
    before: { id: "entry", meal_date: "2026-11-29", created_at: "now", status: "ate", macro_source: "manual", servings_consumed: 1, sodium_mg: 450 } });
  expect(scaled?.sodium_mg).toBe(900);
  const expired = expireNutrition({ temporary_nutrition: true, eaten_meals: 2, totals: { sodium_mg: 1000 }, averages: { sodium_mg: 500 },
    daily_totals: [{ meal_date: "empty", eaten_meals: 0 }, { meal_date: "skipped", eaten_meals: 0 }, { meal_date: "logged", eaten_meals: 2 }] }) as { sodium_unavailable_count: number; daily_totals: { sodium_unavailable_count: number }[] };
  expect(expired.sodium_unavailable_count).toBe(2);
  expect(expired.daily_totals.map(day => day.sodium_unavailable_count)).toEqual([0, 0, 2]);
  const expiredBuckets = trendBuckets(expired.daily_totals as MacroDayTotal[]);
  expect(expiredBuckets.find(bucket => bucket.start === "empty")?.sodium_mg).toBe(0);
  expect(expiredBuckets.find(bucket => bucket.start === "skipped")?.sodium_mg).toBe(0);
  expect(expiredBuckets.find(bucket => bucket.start === "logged")?.sodium_mg).toBeNull();
  const day = { meal_date: "2026-11-29", sodium_mg: 400, sodium_unavailable_count: 1, calories: 400, protein_g: 20 } as MacroDayTotal;
  expect(trendBuckets([day])[0].sodium_mg).toBeNull();
  expect(trendBuckets([{ ...day, sodium_mg: 0, sodium_unavailable_count: 0 }])[0].sodium_mg).toBe(0);
});
