import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import { FlatList } from "react-native";
import { RecipeLogPicker } from "@/features/recipes/RecipeLogPicker";
import { calculatedRecipeCalories, createCalorieLookupQueue } from "@/features/recipes/recipePickerNutrition";
import { Calculation } from "@/features/premium/calculator";
import { apiFetch } from "@/services/api";
import { setDeviceOffline } from "@/services/offlineStore";
import { Recipe } from "@/services/types";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("@/services/api", () => ({ apiFetch: jest.fn() }));
const request = jest.mocked(apiFetch);
const manual = { id: "manual", name: "Sauce", servings: 30, nutrition: { calories: 86 } } as Recipe;
const beans = { id: "beans", name: "Black beans", servings: 4, calculator_id: "calc-beans" } as Recipe;
const soda = { id: "soda", name: "Soda", servings: 1, calculator_id: "calc-soda" } as Recipe;
function calculation(calories: number | null = 400, servings = 4, nutrition_unavailable = false) {
  return { servings, totals: { calories }, nutrition_unavailable, temporary_nutrition: true } as Calculation;
}
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const onSelect = jest.fn();
  const screen = render(<QueryClientProvider client={client}><RecipeLogPicker onSelect={onSelect} /></QueryClientProvider>);
  return { ...screen, onSelect, client,
    view: (...items: Recipe[]) => fireEvent(screen.getByTestId("recipe-log-list"), "onViewableItemsChanged", {
      viewableItems: items.map(item => ({ item, isViewable: true, key: item.id, index: 0 }))
    }), close: () => { screen.unmount(); client.clear(); } };
}
async function tick(ms = 0) { await act(async () => { await jest.advanceTimersByTimeAsync(ms); }); }
beforeEach(() => {
  jest.useFakeTimers(); setDeviceOffline(false);
  request.mockReset().mockImplementation(async path => path.startsWith("/api/v1/recipes?") ? [manual, beans, soda] : calculation());
});
afterEach(() => { setDeviceOffline(false); jest.useRealTimers(); });

test("picker shows manual calories immediately and only resolves visible calculator recipes", async () => {
  const screen = mount();
  try {
    await tick();
    expect(screen.getByText("86 cal / serving")).toBeTruthy();
    expect(screen.getAllByText("Calculated nutrition")).toHaveLength(2);
    expect(request.mock.calls.filter(([path]) => path.includes("/calculations/"))).toHaveLength(0);
    screen.view(beans); await tick(1);
    expect(screen.getByText("100 cal / serving")).toBeTruthy();
    expect(screen.queryByText("Calories not entered")).toBeNull();
    expect(screen.getAllByText("Powered by fatsecret Platform API")).toHaveLength(1);
    expect(request.mock.calls.filter(([path]) => path.includes("/calculations/"))).toHaveLength(1);
    fireEvent.press(screen.getByLabelText("Log Black beans"));
    expect(screen.onSelect).toHaveBeenCalledWith(beans);
    expect(request.mock.calls.filter(([, options]) => options?.method)).toHaveLength(0);
  } finally { screen.close(); }
});

test("unknown manual calories are distinct from unavailable or partial calculated nutrition", async () => {
  request.mockImplementation(async path => path.startsWith("/api/v1/recipes?") ? [{ ...manual, nutrition: null }, beans] : calculation(400, 4, true));
  const screen = mount();
  try {
    await tick(); screen.view(beans); await tick(1);
    expect(screen.getByText("Calories not entered")).toBeTruthy();
    expect(screen.getByText("Calories unavailable")).toBeTruthy();
    expect(screen.queryByText("100 cal / serving")).toBeNull();
    expect(screen.getByLabelText("Refresh calories")).toBeTruthy();
  } finally { screen.close(); }
});

test("offline calculated rows hide cached values and never query the provider", async () => {
  const screen = mount();
  try {
    await tick(); screen.view(beans); await tick(1);
    expect(screen.getByText("100 cal / serving")).toBeTruthy();
    const count = request.mock.calls.length;
    act(() => setDeviceOffline(true)); await tick();
    expect(screen.queryByText("100 cal / serving")).toBeNull();
    expect(screen.getAllByText("Reconnect to view calories")).toHaveLength(2);
    expect(screen.getByText("86 cal / serving")).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(count);
  } finally { screen.close(); }
});

test("failed refresh is not misreported as missing calories and explicit retry recovers", async () => {
  let fail = true;
  request.mockImplementation(async path => {
    if (path.startsWith("/api/v1/recipes?")) return [beans];
    if (fail) throw new Error("Unavailable");
    return calculation(0);
  });
  const screen = mount();
  try {
    await tick(); screen.view(beans); await tick(1);
    expect(screen.getByText("Calories unavailable")).toBeTruthy();
    expect(screen.queryByText("Calories not entered")).toBeNull();
    fail = false;
    fireEvent.press(screen.getByLabelText("Refresh calories")); await tick(3500);
    expect(screen.getByText("0 cal / serving")).toBeTruthy();
  } finally { screen.close(); }
});

test("closing or scrolling away cancels queued offscreen lookups", async () => {
  const screen = mount();
  try {
    await tick(); screen.view(beans, soda); await tick(1);
    expect(request.mock.calls.filter(([path]) => path.includes("/calculations/"))).toHaveLength(1);
    screen.view(beans); await tick(4000);
    expect(request.mock.calls.some(([path]) => path.endsWith("calc-soda"))).toBe(false);
  } finally { screen.close(); }
});

test("search keeps clearing, selection, and pagination intact without fetching invisible nutrition", async () => {
  const page = Array.from({ length: 30 }, (_, index) => ({ ...manual, id: `r-${index}`, name: `Recipe ${index}` }));
  request.mockImplementation(async path => path.includes("q=beans") ? [beans] : path.includes("offset=30") ? [soda] : page);
  const screen = mount();
  try {
    await tick(); fireEvent.press(screen.getByLabelText("More recipes")); await tick();
    expect(screen.UNSAFE_getByType(FlatList).props.data).toHaveLength(31);
    expect(request.mock.calls.some(([path]) => path.includes("offset=30"))).toBe(true);
    fireEvent.changeText(screen.getByLabelText("Search recipes to log"), "beans"); await tick();
    expect(screen.getByLabelText("Log Black beans")).toBeTruthy();
    expect(screen.queryByLabelText("Log Recipe 0")).toBeNull();
    fireEvent.press(screen.getByLabelText("Clear search")); await tick();
    expect(screen.getByLabelText("Search recipes to log").props.value).toBe("");
    expect(request.mock.calls.some(([path]) => path.includes("/calculations/"))).toBe(false);
  } finally { screen.close(); }
});

test.each([
  [400, 4, false, 100], [0, 4, false, 0], [500, 3, false, 166.67],
  [null, 4, false, null], [400, 0, false, null], [400, NaN, false, null],
  [NaN, 4, false, null], [-10, 4, false, null], [400, 4, true, null]
])("calorie summary respects yield and unknown values (%s, %s)", (calories, servings, unavailable, expected) => {
  expect(calculatedRecipeCalories(calculation(calories as number | null, servings as number, unavailable as boolean))).toBe(expected);
});

test("lookup queue serializes requests, spaces starts, and respects rate-limit cooldown", async () => {
  const queue = createCalorieLookupQueue(), signal = new AbortController().signal;
  const first = jest.fn().mockRejectedValue(Object.assign(new Error("Rate limited"), { status: 429, retryAfterSeconds: 10 }));
  const second = jest.fn().mockResolvedValue(calculation());
  const a = queue(first, signal).catch(error => error);
  const b = queue(second, signal);
  await tick(1); expect(first).toHaveBeenCalledTimes(1); expect(second).not.toHaveBeenCalled();
  await tick(9998); expect(second).not.toHaveBeenCalled();
  await tick(2); expect(second).toHaveBeenCalledTimes(1);
  await expect(a).resolves.toMatchObject({ status: 429 }); await expect(b).resolves.toMatchObject({ servings: 4 });
});

test("a slow request finishes before the queue starts another request", async () => {
  const queue = createCalorieLookupQueue(), signal = new AbortController().signal;
  let finish!: (value: Calculation) => void;
  const second = jest.fn().mockResolvedValue(calculation());
  const a = queue(() => new Promise(resolve => { finish = resolve; }), signal);
  const b = queue(second, signal);
  await tick(8000); expect(second).not.toHaveBeenCalled();
  finish(calculation()); await tick(1);
  expect(second).toHaveBeenCalledTimes(1);
  await expect(a).resolves.toMatchObject({ servings: 4 }); await expect(b).resolves.toMatchObject({ servings: 4 });
});

test("going offline cancels pending queued rows", async () => {
  const screen = mount();
  try {
    await tick(); screen.view(beans, soda); await tick(1);
    act(() => setDeviceOffline(true)); await tick(4000);
    expect(request.mock.calls.some(([path]) => path.endsWith("calc-soda"))).toBe(false);
    expect(screen.getAllByText("Reconnect to view calories")).toHaveLength(2);
  } finally { screen.close(); }
});
