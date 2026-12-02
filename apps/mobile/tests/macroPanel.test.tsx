import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { Share } from "react-native";
import { PremiumMacroPanel } from "@/features/premium/PremiumMacroPanel";
import { todayISO } from "@/features/premium/macroDates";
import { apiFetch } from "@/services/api";
import { GRAMS_PER_OUNCE } from "@/services/weightUnits";
import { useOfflineStatus } from "@/services/offlineStore";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-linking", () => ({ openURL: jest.fn() }));
jest.mock("@/services/api", () => ({ apiFetch: jest.fn(), savedMessage: (message: string) => message }));
jest.mock("react-native-calendars", () => ({ LocaleConfig: { locales: { "": {} }, defaultLocale: "" }, Calendar: ({ onDayPress }: { onDayPress: (day: { dateString: string }) => void }) => {
  const { Button } = jest.requireActual("react-native");
  return <Button title="Pick leap day" onPress={() => onDayPress({ dateString: "2024-02-29" })} />;
} }));
const request = jest.mocked(apiFetch);
const totals = { calories: 500, protein_g: 30, carbs_g: 10, fat_g: 5, fiber_g: 2 };
const analytics = { days: 30, start_date: "2026-09-01", end_date: "2026-09-30", totals, averages: totals,
  targets: {}, days_logged: 1, daily_totals: [
    { meal_date: "2026-09-27", calories: 0, entry_count: 0 },
    { meal_date: "2026-09-28", calories: 500, entry_count: 1 }
  ] };

beforeEach(() => {
  useOfflineStatus.setState({ offline: false });
  request.mockReset().mockImplementation(async (path, init) => {
    if (path.includes("subscription/status")) return { premium_active: true, current_tier: "premium", plans: [] };
    if (path.includes("/summary")) return { start_date: "2026-09-22", end_date: "2026-09-28", eaten_meals: 1, totals };
    if (path.includes("/targets")) return {};
    if (path.includes("/analytics")) return analytics;
    if (path.includes("/export")) return { analytics, entries: [] };
    if (path.includes("/entries")) return init?.method === "POST" ? { id: "new-entry" } : [];
    return {};
  });
});

test("Save as recipe preserves the form, canonical grams and zero values without logging twice", async () => {
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => path === "/api/v1/profile"
    ? { notification_preferences: { protein_unit: "oz" } } : original(path, init));
  const screen = mount();
  try {
    await screen.findByLabelText("Protein ounces");
    expect(screen.getByLabelText("Save as recipe").props.accessibilityState.disabled).toBe(true);
    fireEvent.changeText(screen.getByLabelText("Entry name"), "Protein shake");
    fireEvent.press(screen.getByLabelText("Meal type: Dinner"));
    fireEvent.press(screen.getByText("Beverages", { exact: true }));
    fireEvent.changeText(screen.getByLabelText("Calories"), "160");
    fireEvent.changeText(screen.getByLabelText("Protein ounces"), "1");
    fireEvent.changeText(screen.getByLabelText("Fat grams"), "0");
    fireEvent.changeText(screen.getByLabelText("Entry notes"), "My shake");
    fireEvent.press(screen.getByLabelText("Save as recipe"));
    await screen.findByText("Recipe saved with nutrition for one serving.");
    const call = request.mock.calls.find(([path, init]) => path === "/api/v1/recipes" && init?.method === "POST")!;
    expect(JSON.parse(String(call[1]?.body))).toMatchObject({ name: "Protein shake", description: "My shake", servings: 1,
      meal_type: "beverage", nutrition: { calories: 160, protein_g: 28.35, fat_g: 0, carbs_g: null, fiber_g: null } });
    expect(request.mock.calls.some(([path, init]) => path.endsWith("/entries") && init?.method === "POST")).toBe(false);
    expect(screen.getByLabelText("Entry name").props.value).toBe("Protein shake");
    expect(screen.getByLabelText("Recipe saved").props.accessibilityState.disabled).toBe(true);
    fireEvent.changeText(screen.getByLabelText("Entry name"), "Protein smoothie");
    expect(screen.getByLabelText("Save as recipe").props.accessibilityState.disabled).toBe(false);
  } finally { screen.close(); }
});

test("entry actions label the calculator and retain update, clear, recipe save and delete when editing", async () => {
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => {
    if (path.includes("/entries")) return init?.method === "DELETE" ? { status: "deleted" } : [{
      id: "manual-entry", meal_date: todayISO(), entry_name: "My snack", meal_label: "snack", status: "ate",
      servings_consumed: 1, calories: 100, protein_g: 2
    }];
    return original(path, init);
  });
  const screen = mount();
  try {
    await screen.findByLabelText("Entry name");
    expect(screen.getByText("Calculator", { exact: true })).toBeTruthy();
    expect(screen.getByLabelText("Add").props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText("Clear")).toBeTruthy();
    expect(screen.getByLabelText("Open macro calculator")).toBeTruthy();
    fireEvent.press(await screen.findByText("My snack", { exact: true }));
    expect(screen.getByLabelText("Update")).toBeTruthy();
    expect(screen.getByLabelText("Save as recipe")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Delete"));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/api/v1/macros/entries/manual-entry", { method: "DELETE" }));
    await screen.findByText("Macro entry removed.");
    expect(screen.getByLabelText("Entry name").props.value).toBe("");
  } finally { screen.close(); }
});

test("recipe-save errors preserve the form and offline recipe creation is disabled", async () => {
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => {
    if (path === "/api/v1/recipes") throw new Error("Recipe save failed");
    return original(path, init);
  });
  const screen = mount();
  try {
    await screen.findByLabelText("Entry name");
    fireEvent.changeText(screen.getByLabelText("Entry name"), "My soup");
    fireEvent.press(screen.getByLabelText("Save as recipe"));
    await screen.findByText("Recipe save failed");
    expect(screen.getByLabelText("Entry name").props.value).toBe("My soup");
    act(() => useOfflineStatus.setState({ offline: true }));
    expect(screen.getByLabelText("Save as recipe").props.accessibilityState.disabled).toBe(true);
  } finally { screen.close(); useOfflineStatus.setState({ offline: false }); }
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } });
  const screen = render(<QueryClientProvider client={client}><PremiumMacroPanel /></QueryClientProvider>);
  return { ...screen, close: () => { screen.unmount(); client.clear(); } };
}

test("macro success is transient, invalid dates do not query, and errors stay visible", async () => {
  jest.useFakeTimers();
  const screen = mount();
  try {
    await screen.findByLabelText("Entry name");
    expect(screen.getByText("Last 7 days")).toBeTruthy();
    expect(screen.queryByText("Testing access code")).toBeNull();
    fireEvent.changeText(screen.getByLabelText("Entry name"), "Breakfast oats");
    fireEvent.press(screen.getByLabelText("Meal type: Dinner"));
    fireEvent.press(screen.getByText("Breakfast"));
    fireEvent.changeText(screen.getByLabelText("Calories"), "250");
    fireEvent.press(screen.getByLabelText("Add"));
    await screen.findByText("Macro entry added.");
    await act(async () => { jest.advanceTimersByTime(5000); });
    expect(screen.queryByText("Macro entry added.")).toBeNull();
    fireEvent.changeText(screen.getByLabelText("Macro date"), "2026-09-");
    expect(screen.getByText("Enter a date as YYYY-MM-DD.")).toBeTruthy();
    expect(request.mock.calls.some(([path]) => path.includes("start_date=2026-09-&"))).toBe(false);
    fireEvent.changeText(screen.getByLabelText("Macro date"), todayISO());
    fireEvent.changeText(screen.getByLabelText("Entry name"), "Error fixture");
    request.mockRejectedValue(new Error("Save failed, retry."));
    fireEvent.press(screen.getByLabelText("Add"));
    await screen.findByText("Save failed, retry.");
    await act(async () => { jest.advanceTimersByTime(5000); });
    expect(screen.getByText("Save failed, retry.")).toBeTruthy();
  } finally { screen.close(); }
}, 20_000);

test("date popup loads the exact historic day and calendar filters hide empty days", async () => {
  const screen = mount();
  try {
    await screen.findByLabelText("Choose macro date");
    fireEvent.press(screen.getByLabelText("Choose macro date"));
    fireEvent.press(screen.getByText("Pick leap day"));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/api/v1/macros/entries?start_date=2024-02-29&end_date=2024-02-29"));
    expect(screen.queryByText("Choose date")).toBeNull();
    fireEvent.press(screen.getByText("Calendar", { exact: true }));
    await screen.findByLabelText("2026-09-27: 0 calories, 0 entries");
    expect(screen.getByText("Cal", { exact: true })).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Filter days: All days"));
    fireEvent.press(screen.getByLabelText("Logged days"));
    expect(screen.queryByLabelText("2026-09-27: 0 calories, 0 entries")).toBeNull();
    fireEvent.press(screen.getByLabelText("2026-09-28: 500 calories, 1 entries"));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/api/v1/macros/entries?start_date=2026-09-28&end_date=2026-09-28"));
  } finally { screen.close(); }
});

test.each([false, true])("manual/AI calculator uses the selected tracker date (AI: %s)", async assistant => {
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => {
    if (path.endsWith("/nutrition/consent")) return { accepted: true, terms_version: "test" };
    if (path.endsWith("/nutrition/ai/status")) return { enabled: true, voice_enabled: false };
    if (path.endsWith("/nutrition/ai/drafts") && init?.method === "POST") return {
      request_id: "draft", status: "ready", name: "Egg breakfast", meal_label: "breakfast",
      items: [{ name: "Egg", search_term: "egg", quantity: 2, unit: "each", food_id: "42", food_name: "Egg",
        servings: [{ serving_id: "7", serving_description: "1 egg", measurement_description: "each", number_of_units: "1", calories: "74" }] }]
    };
    if (path.endsWith("/nutrition/calculations") && init?.method === "POST") return {
      id: "saved", entry_id: "entry", meal_date: JSON.parse(String(init.body)).meal_date
    };
    return original(path, init);
  });
  const screen = mount();
  try {
    await screen.findByLabelText("Macro date");
    fireEvent.changeText(screen.getByLabelText("Macro date"), "2024-02-29");
    if (assistant) {
      fireEvent.press(await screen.findByLabelText("Describe a meal"));
      fireEvent.changeText(await screen.findByLabelText("Meal description"), "Two eggs");
      fireEvent.press(screen.getByLabelText("Preview meal"));
      fireEvent.press(await screen.findByLabelText("Continue to calculator"));
    } else {
      fireEvent.press(screen.getByLabelText("Open macro calculator"));
      fireEvent.changeText(await screen.findByLabelText("Calculator item name"), "Toast");
      fireEvent.press(screen.getByLabelText("Add item"));
    }
    await screen.findByText("Meal date: 2024-02-29");
    fireEvent.press(screen.getByLabelText("Log meal"));
    if (!assistant) fireEvent.changeText(screen.getByLabelText("Calculation name"), "Toast breakfast");
    fireEvent.press(screen.getByLabelText("Add to day"));
    await waitFor(() => expect(request.mock.calls.some(([path, init]) => path.endsWith("/nutrition/calculations") && init?.method === "POST")).toBe(true));
    const write = request.mock.calls.find(([path, init]) => path.endsWith("/nutrition/calculations") && init?.method === "POST")!;
    expect(JSON.parse(String(write[1]?.body)).meal_date).toBe("2024-02-29");
    await waitFor(() => expect(screen.queryByLabelText("Close macro calculator")).toBeNull());
    expect(screen.getByLabelText("Macro date").props.value).toBe("2024-02-29");
  } finally { screen.close(); }
});

test("meal dropdown retains all five choices and nutrition labels remain visible with filled values", async () => {
  const screen = mount();
  try {
    await screen.findByLabelText("Entry name");
    fireEvent.press(screen.getByLabelText("Meal type: Dinner"));
    for (const label of ["Breakfast", "Lunch", "Dinner", "Snack", "Beverages"]) {
      expect(screen.getByRole("radio", { name: label })).toBeTruthy();
    }
    fireEvent.press(screen.getByRole("radio", { name: "Breakfast" }));
    expect(screen.getByLabelText("Meal type: Breakfast")).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Beverages" })).toBeNull();
    expect(screen.queryByLabelText("Daily calories target")).toBeNull();
    fireEvent.changeText(screen.getByLabelText("Calories"), "500");
    fireEvent.changeText(screen.getByLabelText("Protein grams"), "30");
    expect(screen.getAllByText("Protein (g)")).toHaveLength(1);
    expect(screen.getAllByText("Carbs (g)")).toHaveLength(1);
    expect(screen.getAllByText("Fat (g)")).toHaveLength(1);
    expect(screen.getByText("Fiber (g)")).toBeTruthy();
    expect(screen.queryByText("Goal")).toBeNull();
  } finally { screen.close(); }
});

test("all-time Trends and its export use the same selected period", async () => {
  const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
  const screen = mount();
  try {
    await screen.findByText("Trends");
    fireEvent.press(screen.getByText("Trends"));
    await screen.findByText("30-day analytics");
    fireEvent.press(screen.getByLabelText("Analytics period: Last 30 days"));
    fireEvent.press(screen.getByLabelText("All time"));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/api/v1/macros/analytics?all_time=true"));
    await screen.findByText("All-time analytics");
    await waitFor(() => expect(screen.getByLabelText("Export analytics").props.accessibilityState.disabled).toBe(false));
    fireEvent.press(screen.getByLabelText("Export analytics"));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/api/v1/macros/export?all_time=true"));
    await waitFor(() => expect(share).toHaveBeenCalled());
  } finally { screen.close(); }
});

test("summary period persists across mounts without overwriting other preferences", async () => {
  let profile = { notification_preferences: { macro_summary_days: 14, confirm_plan_reset: false }, household_size: 2 };
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => {
    if (path === "/api/v1/profile") {
      if (init?.method === "PUT") profile = JSON.parse(String(init.body));
      return { ...profile };
    }
    return original(path, init);
  });
  const screen = mount();
  try {
    await screen.findByLabelText("Summary period: Last 14 days");
    await waitFor(() => expect(request).toHaveBeenCalledWith(`/api/v1/macros/summary?days=14&end_date=${todayISO()}`));
    fireEvent.press(screen.getByLabelText("Summary period: Last 14 days"));
    fireEvent.changeText(screen.getByLabelText("Summary days"), "21");
    fireEvent.press(screen.getByLabelText("Apply summary period"));
    await waitFor(() => expect(profile.notification_preferences.macro_summary_days).toBe(21));
    expect(profile.notification_preferences.confirm_plan_reset).toBe(false);
    await waitFor(() => expect(request).toHaveBeenCalledWith(`/api/v1/macros/summary?days=21&end_date=${todayISO()}`));
  } finally { screen.close(); }
  const again = mount();
  try { await again.findByLabelText("Summary period: Last 21 days"); }
  finally { again.close(); }
});

test("macro ounce inputs submit grams while calories remain unchanged", async () => {
  const original = request.getMockImplementation()!;
  request.mockImplementation(async (path, init) => path === "/api/v1/profile"
    ? { notification_preferences: { protein_unit: "oz", fiber_unit: "oz" } } : original(path, init));
  const screen = mount();
  try {
    await screen.findByLabelText("Protein ounces");
    expect(screen.getByText("1.058 oz")).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText("Entry name"), "Shake");
    fireEvent.changeText(screen.getByLabelText("Calories"), "160");
    fireEvent.changeText(screen.getByLabelText("Protein ounces"), "1");
    fireEvent.changeText(screen.getByLabelText("Fat grams"), "0");
    fireEvent.changeText(screen.getByLabelText("Sodium (mg)"), "450");
    expect(screen.getByLabelText("Carbs grams")).toBeTruthy();
    expect(screen.getByLabelText("Fiber ounces")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Add"));
    await screen.findByText("Macro entry added.");
    const entry = JSON.parse(String(request.mock.calls.find(([path, init]) => path.endsWith("/entries") && init?.method === "POST")![1]?.body));
    expect(entry).toMatchObject({ calories: 160, protein_g: GRAMS_PER_OUNCE, fat_g: 0, carbs_g: null, sodium_mg: 450 });
    expect(screen.getByLabelText("Sodium (mg)").props.value).toBe("");
  } finally { screen.close(); }
});
