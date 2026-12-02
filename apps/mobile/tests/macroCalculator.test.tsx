import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { MacroCalculator } from "@/features/premium/MacroCalculator";
import { CalculatorRow, calculationItems, calculationTotal, servingNutrition } from "@/features/premium/calculator";
import { apiFetch } from "@/services/api";
import { useOfflineStatus } from "@/services/offlineStore";
import { expireNutrition, hasTemporaryNutrition } from "@/services/temporaryNutrition";
import { todayISO } from "@/features/premium/macroDates";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-calendars", () => ({ LocaleConfig: { locales: { "": {} }, defaultLocale: "" }, Calendar: jest.requireActual("react-native").View }));
jest.mock("@/services/api", () => ({ apiFetch: jest.fn() }));
const request = jest.mocked(apiFetch);
const values = { calories: 74, protein_g: 6.29, carbs_g: 0.38, fat_g: 4.97, fiber_g: 0 };
const row: CalculatorRow = { key: "one", source: "manual", name: "My egg", portions: 2, values };
beforeEach(() => {
  useOfflineStatus.setState({ offline: false });
  request.mockReset().mockImplementation(async (path, init) => {
    if (path.endsWith("/consent")) return { accepted: true, terms_version: "fatsecret-terms-v1" };
    if (path.includes("foods/search")) return { data: { foods: { food: { food_id: "3092", food_name: "Egg", food_description: "74 calories per large egg" } } } };
    if (path.includes("foods/3092")) return { data: { food: { servings: { serving: { serving_id: "11206", serving_description: "1 large", calories: "74", protein: "6.29", carbohydrate: ".38", fat: "4.97", fiber: "0" } } } } };
    if (path.endsWith("calculations/preview")) return { resolved_items: [values], serving_labels: ["1 large"], nutrition_unavailable: false };
    if (path.includes("calculations") && init?.method) return { id: "saved", entry_id: "entry", meal_date: JSON.parse(String(init.body)).meal_date };
    return {};
  });
});
async function mount(ready = true, calculationId?: string, initialMealDate?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false }, mutations: { gcTime: 0, retry: false } } });
  const saved = jest.fn(), close = jest.fn();
  const screen = render(<QueryClientProvider client={client}><MacroCalculator calculationId={calculationId} initialMealDate={initialMealDate} onClose={close} onSaved={saved} /></QueryClientProvider>);
  if (ready) await screen.findByLabelText(calculationId ? "Update calculation" : "Calculator item name");
  return { ...screen, client, saved, close, cleanup: () => { screen.unmount(); client.clear(); } };
}

test("accepting nutrition consent invalidates macro views that may have unresolved values", async () => {
  let accepted = false;
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => {
    if (!path.endsWith("/consent")) return original(path, init);
    if (init?.method === "POST") accepted = true;
    return { accepted, terms_version: "fatsecret-terms-v1" };
  });
  const screen = await mount(false);
  try {
    await screen.findByLabelText("Agree and continue");
    for (const key of ["macro-summary", "macro-analytics", "recipes"]) screen.client.setQueryDefaults([key], { gcTime: 60000 });
    screen.client.setQueryData(["macro-summary", 7], { nutrition_unavailable_count: 1 });
    screen.client.setQueryData(["macro-analytics", "dashboard"], { nutrition_unavailable_count: 1 });
    screen.client.setQueryData(["recipes"], []);
    fireEvent.press(screen.getByLabelText("Agree and continue"));
    await screen.findByLabelText("Calculator item name");
    expect(screen.client.getQueryState(["macro-summary", 7])?.isInvalidated).toBe(true);
    expect(screen.client.getQueryState(["macro-analytics", "dashboard"])?.isInvalidated).toBe(true);
    expect(screen.client.getQueryState(["recipes"])?.isInvalidated).toBe(false);
    expect(screen.queryByLabelText("Agree and continue")).toBeNull();
  } finally { screen.cleanup(); }
});

test("calendar changes the meal date without discarding an unfinished item or saving automatically", async () => {
  const screen = await mount(true, undefined, "2024-02-28");
  try {
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "Burger and fries");
    fireEvent.changeText(screen.getByLabelText("Calories"), "850");
    fireEvent.press(screen.getByLabelText("Change meal date"));
    expect(screen.getByTestId("macro-calendar").props.initialDate).toBe("2024-02-28");
    fireEvent(screen.getByTestId("macro-calendar"), "dayPress", { dateString: "2024-02-29" });
    expect(screen.getByText("Meal date: 2024-02-29")).toBeTruthy();
    expect(screen.getByLabelText("Calculator item name").props.value).toBe("Burger and fries");
    expect(screen.getByLabelText("Calories").props.value).toBe("850");
    expect(request.mock.calls.some(([, init]) => init?.method)).toBe(false);
    fireEvent.press(screen.getByLabelText("Add item"));
    fireEvent.press(screen.getByLabelText("Log meal"));
    fireEvent.changeText(screen.getByLabelText("Calculation name"), "Burger meal");
    expect(screen.queryByLabelText("Add to today")).toBeNull();
    fireEvent.press(screen.getByLabelText("Add to day"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalledTimes(1));
    const write = request.mock.calls.find(([path, init]) => path.endsWith("/calculations") && init?.method === "POST")!;
    expect(JSON.parse(String(write[1]?.body))).toMatchObject({ meal_date: "2024-02-29", items: [
      { name: "Burger and fries", portions: 1, nutrition: { calories: 850 } }
    ] });
  } finally { screen.cleanup(); }
});

test("cancelling the calendar retains the selected tracker day for a new calculation", async () => {
  const screen = await mount(true, undefined, "2024-02-29");
  try {
    fireEvent.press(screen.getByLabelText("Change meal date"));
    fireEvent.press(screen.getByLabelText("Dismiss calendar"));
    expect(screen.getByText("Meal date: 2024-02-29")).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "Toast");
    fireEvent.press(screen.getByLabelText("Add item"));
    fireEvent.press(screen.getByLabelText("Log meal"));
    fireEvent.changeText(screen.getByLabelText("Calculation name"), "Breakfast");
    fireEvent.press(screen.getByLabelText("Add to day"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    expect(screen.saved.mock.calls[0][0].meal_date).toBe("2024-02-29");
  } finally { screen.cleanup(); }
});

function mockLoggedCalculation(recipe = false) {
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => path.endsWith("calculations/old") && !init?.method ? {
    id: "old", entry_id: recipe ? null : "entry", recipe_id: recipe ? "recipe" : null,
    name: "Burger meal", meal_label: "dinner", meal_date: recipe ? null : "2024-02-28", servings: 1,
    items: [{ source: "manual", name: "Burger and fries", portions: 1, nutrition: values }], resolved_items: [values]
  } : original(path, init));
}

test("an existing calculation opens on its saved day and moves the same entry when confirmed", async () => {
  mockLoggedCalculation();
  const screen = await mount(true, "old", todayISO());
  try {
    for (const day of ["2024-02-28", "2024-02-29"]) {
      screen.client.setQueryDefaults(["macro-entries", day], { gcTime: 60000 });
      screen.client.setQueryData(["macro-entries", day], []);
    }
    expect(screen.getByText("Meal date: 2024-02-28")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Change meal date"));
    fireEvent(screen.getByTestId("macro-calendar"), "dayPress", { dateString: "2024-02-29" });
    expect(request.mock.calls.some(([, init]) => init?.method)).toBe(false);
    fireEvent.press(screen.getByLabelText("Update calculation"));
    expect(screen.getByText("Meal date: 2024-02-29")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Update"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    const writes = request.mock.calls.filter(([, init]) => init?.method);
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe("/api/v1/nutrition/calculations/old");
    expect(writes[0][1]?.method).toBe("PUT");
    expect(JSON.parse(String(writes[0][1]?.body))).toMatchObject({ meal_date: "2024-02-29", destination: "entry",
      items: [{ source: "manual", name: "Burger and fries", portions: 1, nutrition: values }] });
    for (const day of ["2024-02-28", "2024-02-29"]) expect(screen.client.getQueryState(["macro-entries", day])?.isInvalidated).toBe(true);
  } finally { screen.cleanup(); }
});

test("date can also be corrected in final confirmation, while saved recipes have no diary date control", async () => {
  mockLoggedCalculation();
  const screen = await mount(true, "old");
  try {
    fireEvent.press(screen.getByLabelText("Update calculation"));
    fireEvent.press(screen.getByLabelText("Change meal date"));
    fireEvent(screen.getByTestId("macro-calendar"), "dayPress", { dateString: "2024-02-29" });
    fireEvent.press(screen.getByLabelText("Back"));
    expect(screen.getByText("Meal date: 2024-02-29")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Update calculation"));
    fireEvent.press(screen.getByLabelText("Update"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    expect(screen.saved.mock.calls[0][0].meal_date).toBe("2024-02-29");
  } finally { screen.cleanup(); }
  mockLoggedCalculation(true);
  const recipe = await mount(true, "old");
  try { expect(recipe.queryByLabelText("Change meal date")).toBeNull(); }
  finally { recipe.cleanup(); }
});

test("an unchanged existing meal keeps its original date rather than defaulting to today", async () => {
  mockLoggedCalculation();
  const screen = await mount(true, "old", todayISO());
  try {
    fireEvent.press(screen.getByLabelText("Update calculation"));
    fireEvent.press(screen.getByLabelText("Update"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    expect(screen.saved.mock.calls[0][0].meal_date).toBe("2024-02-28");
  } finally { screen.cleanup(); }
});

test("the calendar cannot change a date while its entry is being saved", async () => {
  let resolve!: (value: { id: string; entry_id: string; meal_date: string }) => void;
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => path.endsWith("/calculations") && init?.method === "POST"
    ? new Promise(done => { resolve = done; }) : original(path, init));
  const screen = await mount();
  try {
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "Toast");
    fireEvent.press(screen.getByLabelText("Add item"));
    fireEvent.press(screen.getByLabelText("Log meal"));
    fireEvent.changeText(screen.getByLabelText("Calculation name"), "Breakfast");
    fireEvent.press(screen.getByLabelText("Add to today"));
    expect(screen.getByLabelText("Change meal date").props.accessibilityState.disabled).toBe(true);
    fireEvent.press(screen.getByLabelText("Change meal date"));
    expect(screen.queryByTestId("macro-calendar")).toBeNull();
    await act(async () => resolve({ id: "saved", entry_id: "entry", meal_date: todayISO() }));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
  } finally { screen.cleanup(); }
});

test("changing the date after a failed save uses a new idempotency key", async () => {
  const original = request.getMockImplementation()!;
  let attempts = 0;
  request.mockImplementation(async (path, init) => {
    if (path.endsWith("/calculations") && init?.method === "POST" && attempts++ === 0) throw new Error("Save interrupted");
    return original(path, init);
  });
  const screen = await mount(true, undefined, "2024-02-28");
  try {
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "Toast");
    fireEvent.press(screen.getByLabelText("Add item"));
    fireEvent.press(screen.getByLabelText("Log meal"));
    fireEvent.changeText(screen.getByLabelText("Calculation name"), "Breakfast");
    fireEvent.press(screen.getByLabelText("Add to day"));
    await screen.findByText("Save interrupted");
    fireEvent.press(screen.getByLabelText("Change meal date"));
    fireEvent(screen.getByTestId("macro-calendar"), "dayPress", { dateString: "2024-02-29" });
    fireEvent.press(screen.getByLabelText("Add to day"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    const writes = request.mock.calls.filter(([path, init]) => path.endsWith("/calculations") && init?.method === "POST");
    const first = JSON.parse(String(writes[0][1]?.body)), second = JSON.parse(String(writes[1][1]?.body));
    expect(first.meal_date).toBe("2024-02-28"); expect(second.meal_date).toBe("2024-02-29");
    expect(first.request_id).not.toBe(second.request_id); expect(first.items).toEqual(second.items);
  } finally { screen.cleanup(); }
});

test("portion math preserves zeros, unknown nutrients and expired provider views", () => {
  expect(calculationTotal([row])).toEqual({ calories: 148, protein_g: 12.58, carbs_g: .76, fat_g: 9.94, fiber_g: 0, sodium_mg: null });
  expect(calculationTotal([row, { ...row, values: { ...values, protein_g: null } }]).protein_g).toBeNull();
  expect(calculationTotal([{ ...row, expires: 10 }], 10).calories).toBeNull();
  expect(servingNutrition({ calories: "0", protein: "not readable" })).toMatchObject({ calories: 0, protein_g: null, fiber_g: null });
});

test("editing a rounded portion display leaves its saved calculation precision intact", async () => {
  const precise = 0.5669904625;
  const screen = await mount();
  try {
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "Measured food");
    fireEvent.changeText(screen.getByLabelText("Calories"), "100");
    fireEvent.changeText(screen.getByLabelText("Calculator item servings"), String(precise));
    fireEvent.press(screen.getByLabelText("Add item"));
    expect(screen.getByText(/0.567 servings/)).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Edit Measured food"));
    expect(screen.getByLabelText("Calculator item servings").props.value).toBe("0.567");
    fireEvent.press(screen.getByLabelText("Update item"));
    fireEvent.press(screen.getByLabelText("Log meal"));
    fireEvent.changeText(screen.getByLabelText("Calculation name"), "Measured meal");
    fireEvent.press(screen.getByLabelText("Add to today"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    const call = request.mock.calls.find(([path, init]) => path.endsWith("/calculations") && init?.method === "POST");
    expect(JSON.parse(String(call?.[1]?.body)).items[0].portions).toBe(precise);
  } finally { screen.cleanup(); }
});
test("database save payload strips all temporary nutrition and UI-only fields", () => {
  expect(calculationItems([{ ...row, source: "fatsecret", food_id: "3092", serving_id: "11206", expires: 1000, foodLabel: "Provider food name", servingLabel: "Provider description" }])).toEqual([
    { source: "fatsecret", name: "My egg", portions: 2, food_id: "3092", serving_id: "11206" }
  ]);
  expect(calculationItems([row])[0].nutrition).toEqual(values);
});
test("expired query data drops provider values but keeps references", () => {
  const data = { temporary_nutrition: true, totals: values, items: [{ source: "fatsecret", food_id: "3092" }], resolved_items: [values] };
  expect(hasTemporaryNutrition(data)).toBe(true);
  const expired = expireNutrition(data) as typeof data;
  expect(expired.resolved_items[0].calories).toBeNull();
  expect(expired.totals.calories).toBeNull();
  expect(expired.items[0].food_id).toBe("3092");
  expect(data.resolved_items[0].calories).toBe(74);
  expect(hasTemporaryNutrition(expired)).toBe(false);
});
test("stack supports add, edit, remove, naming and logging to today", async () => {
  const screen = await mount();
  try {
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "My eggs");
    fireEvent.changeText(screen.getByLabelText("Calories"), "74");
    fireEvent.changeText(screen.getByLabelText("Calculator item servings"), "2");
    fireEvent.press(screen.getByLabelText("Add item"));
    expect(screen.getByText("Items (1)")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Edit My eggs"));
    fireEvent.changeText(screen.getByLabelText("Calculator item servings"), "3");
    fireEvent.press(screen.getByLabelText("Update item"));
    fireEvent.press(screen.getByLabelText("New item"));
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "Toast");
    fireEvent.press(screen.getByLabelText("Add item"));
    fireEvent.press(screen.getByLabelText("Remove Toast"));
    fireEvent.press(screen.getByLabelText("Log meal"));
    expect(screen.queryByLabelText("Log meal")).toBeNull();
    expect(screen.saved).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText("Calculation name"), "My breakfast");
    fireEvent.press(screen.getByLabelText("Add to today"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    const call = request.mock.calls.find(([path, init]) => path.endsWith("calculations") && init?.method === "POST")!;
    expect(JSON.parse(String(call[1]?.body))).toMatchObject({ name: "My breakfast", destination: "entry", meal_date: todayISO(), items: [{ name: "My eggs", portions: 3, nutrition: { calories: 74 } }] });
  } finally { screen.cleanup(); }
});
test("explicit search selects serving inside calculator and saves IDs rather than macros", async () => {
  const screen = await mount();
  try {
    fireEvent.press(screen.getByLabelText("Search Database"));
    fireEvent.changeText(screen.getByLabelText("Search food database"), "eggs");
    expect(request.mock.calls.some(([path]) => path.includes("foods/search"))).toBe(false);
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.press(screen.getByLabelText("Search"));
    fireEvent.press(await screen.findByText("Egg", { exact: true }));
    fireEvent.press(await screen.findByText("1 large", { exact: true }));
    expect(screen.getByLabelText("Calculator item name").props.value).toBe("eggs");
    expect(screen.getByText("Egg", { exact: true })).toBeTruthy();
    expect(screen.queryByLabelText("Calories")).toBeNull();
    fireEvent.press(screen.getByLabelText("Add item"));
    fireEvent.press(screen.getByLabelText("Refresh database nutrition"));
    await waitFor(() => expect(request.mock.calls.some(([path]) => path.endsWith("calculations/preview"))).toBe(true));
    await waitFor(() => expect(screen.queryByText("Refreshing nutrition...")).toBeNull());
    const preview = request.mock.calls.find(([path]) => path.endsWith("calculations/preview"))!;
    expect(JSON.parse(String(preview[1]?.body)).items[0].nutrition).toBeUndefined();
    fireEvent.press(screen.getByLabelText("Save as recipe"));
    fireEvent.changeText(screen.getByLabelText("Calculation name"), "Egg breakfast");
    fireEvent.changeText(screen.getByLabelText("Calculation recipe servings"), "2");
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    const call = request.mock.calls.find(([path, init]) => path.endsWith("calculations") && init?.method === "POST")!;
    expect(JSON.parse(String(call[1]?.body))).toMatchObject({ destination: "recipe", servings: 2,
      items: [{ name: "eggs", source: "fatsecret", food_id: "3092", serving_id: "11206" }] });
    expect(JSON.parse(String(call[1]?.body)).items[0].nutrition).toBeUndefined();
  } finally { screen.cleanup(); }
});

test("finishing includes an unfinished item instead of discarding it", async () => {
  const screen = await mount();
  try {
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "Toast");
    fireEvent.changeText(screen.getByLabelText("Calories"), "100");
    fireEvent.press(screen.getByLabelText("Add item"));
    fireEvent.press(screen.getByLabelText("New item"));
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "My eggs");
    fireEvent.changeText(screen.getByLabelText("Calories"), "74");
    fireEvent.press(screen.getByLabelText("Half serving more"));
    expect(screen.getByLabelText("Calculator item servings").props.value).toBe("1.5");
    fireEvent.press(screen.getByLabelText("Save as recipe"));
    fireEvent.changeText(screen.getByLabelText("Calculation name"), "Breakfast");
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    const call = request.mock.calls.find(([path, init]) => path.endsWith("calculations") && init?.method === "POST")!;
    expect(JSON.parse(String(call[1]?.body)).items).toMatchObject([
      { name: "Toast", portions: 1, nutrition: { calories: 100 } },
      { name: "My eggs", portions: 1.5, nutrition: { calories: 74 } }
    ]);
  } finally { screen.cleanup(); }
});

test("invalid pending portions keep the editor and cannot finish", async () => {
  const screen = await mount();
  try {
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "Egg");
    fireEvent.changeText(screen.getByLabelText("Calculator item servings"), "0");
    fireEvent.press(screen.getByLabelText("Save as recipe"));
    expect(screen.getByText("Use more than 0 and up to 100 servings.")).toBeTruthy();
    expect(screen.queryByLabelText("Calculation name")).toBeNull();
    expect(screen.getByLabelText("Calculator item name").props.value).toBe("Egg");
  } finally { screen.cleanup(); }
});

test("New item retains the current item and the total previews pending changes", async () => {
  const screen = await mount();
  try {
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "Toast");
    fireEvent.changeText(screen.getByLabelText("Calories"), "100");
    expect(screen.getByText("Total with this item")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("New item"));
    expect(screen.getByText("Items (1)")).toBeTruthy();
    expect(screen.getByLabelText("Calculator item name").props.value).toBe("");
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "Egg");
    fireEvent.changeText(screen.getByLabelText("Calories"), "74");
    expect(screen.getByText("174")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Add item"));
    expect(screen.getByText("Items (2)")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Edit Egg"));
    fireEvent.changeText(screen.getByLabelText("Calculator item servings"), "2");
    expect(screen.getByText("248")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Cancel item"));
    expect(screen.getByText("174")).toBeTruthy();
  } finally { screen.cleanup(); }
});

test("clearing database search clears results without a provider call", async () => {
  const screen = await mount();
  try {
    fireEvent.press(screen.getByLabelText("Search Database"));
    fireEvent.changeText(screen.getByLabelText("Search food database"), "eggs");
    fireEvent.press(screen.getByLabelText("Search"));
    await screen.findByText("Egg", { exact: true });
    const calls = request.mock.calls.length;
    fireEvent.press(screen.getByLabelText("Clear search"));
    expect(screen.getByLabelText("Search food database").props.value).toBe("");
    expect(screen.queryByText("Egg", { exact: true })).toBeNull();
    expect(request.mock.calls).toHaveLength(calls);
  } finally { screen.cleanup(); }
});

test("a throttled database search keeps its text and waits before a manual retry", async () => {
  let searches = 0;
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => {
    if (path.includes("foods/search") && searches++ === 0) {
      throw Object.assign(new Error("Nutrition database lookup limit reached. Please wait and retry."), {
        status: 429, code: "rate_limit", retryAfterSeconds: 1
      });
    }
    return original(path, init);
  });
  const screen = await mount();
  try {
    fireEvent.press(screen.getByLabelText("Search Database"));
    fireEvent.changeText(screen.getByLabelText("Search food database"), "eggs");
    fireEvent.press(screen.getByLabelText("Search"));
    await screen.findByText("Nutrition database lookup limit reached. Please wait and retry.");
    expect(screen.getByLabelText("Search food database").props.value).toBe("eggs");
    const waiting = screen.getByLabelText("Please wait");
    expect(waiting.props.accessibilityState.disabled).toBe(true);
    fireEvent.press(waiting);
    expect(searches).toBe(1);
    const retry = await screen.findByLabelText("Search", {}, { timeout: 3000 });
    expect(searches).toBe(1);
    fireEvent.press(retry);
    await screen.findByText("Egg", { exact: true });
    expect(searches).toBe(2);
  } finally { screen.cleanup(); }
}, 15000);

test("a logged calculation saves a separate recipe using references, without changing the diary", async () => {
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => {
    if (path.endsWith("calculations/old") && !init?.method) return {
      id: "old", entry_id: "entry", recipe_id: null, name: "My egg", meal_label: "breakfast", meal_date: todayISO(), servings: 1,
      items: [{ source: "fatsecret", name: "Egg", portions: 2, food_id: "3092", serving_id: "11206" }],
      resolved_items: [values], serving_labels: ["1 large"]
    };
    return original(path, init);
  });
  const screen = await mount(true, "old");
  try {
    fireEvent.press(screen.getByLabelText("Change meal date"));
    fireEvent(screen.getByTestId("macro-calendar"), "dayPress", { dateString: "2024-02-29" });
    fireEvent.press(screen.getByLabelText("Save as recipe"));
    fireEvent.changeText(screen.getByLabelText("Calculation name"), "Egg breakfast");
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    const writes = request.mock.calls.filter(([, init]) => init?.method);
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe("/api/v1/nutrition/calculations");
    expect(writes[0][1]?.method).toBe("POST");
    expect(JSON.parse(String(writes[0][1]?.body))).toMatchObject({ destination: "recipe", items: [
      { source: "fatsecret", name: "Egg", portions: 2, food_id: "3092", serving_id: "11206" }
    ] });
    expect(JSON.parse(String(writes[0][1]?.body)).items[0].nutrition).toBeUndefined();
  } finally { screen.cleanup(); }
});
test("failed save retains stack and reuses idempotency key for retry", async () => {
  const original = request.getMockImplementation()!;
  let failures = 1;
  request.mockImplementation(async (path, init) => {
    if (path.endsWith("calculations") && failures-- > 0) throw new Error("Try again");
    return original(path, init);
  });
  const screen = await mount();
  try {
    fireEvent.changeText(screen.getByLabelText("Calculator item name"), "My toast");
    fireEvent.press(screen.getByLabelText("Add item"));
    fireEvent.press(screen.getByLabelText("Log meal"));
    fireEvent.changeText(screen.getByLabelText("Calculation name"), "Breakfast");
    fireEvent.press(screen.getByLabelText("Add to today"));
    await screen.findByText("Try again");
    fireEvent.press(screen.getByLabelText("Add to today"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalled());
    const calls = request.mock.calls.filter(([path, init]) => path.endsWith("calculations") && init?.method === "POST");
    expect(JSON.parse(String(calls[0][1]?.body)).request_id).toBe(JSON.parse(String(calls[1][1]?.body)).request_id);
  } finally { screen.cleanup(); }
});

test("terms are accepted once on the account before opening the calculator", async () => {
  let accepted = false;
  request.mockImplementation(async (path, init) => {
    if (path.endsWith("/consent")) {
      if (init?.method === "POST") accepted = true;
      return { accepted, terms_version: "fatsecret-terms-v1" };
    }
    return {};
  });
  const first = await mount(false);
  try {
    await first.findByLabelText("Agree and continue");
    expect(first.queryByLabelText("Search Database")).toBeNull();
    expect(request.mock.calls.every(([path]) => path.endsWith("/consent"))).toBe(true);
    fireEvent.press(first.getByLabelText("Agree and continue"));
    await first.findByLabelText("Calculator item name");
    expect(first.queryByRole("checkbox")).toBeNull();
  } finally { first.cleanup(); }
  const again = await mount();
  try { expect(again.queryByLabelText("Agree and continue")).toBeNull(); }
  finally { again.cleanup(); }
});
