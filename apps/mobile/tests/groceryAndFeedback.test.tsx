import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import GroceryScreen from "@/app/(tabs)/grocery";
import RecipesScreen from "@/app/(tabs)/recipes";
import { RecipeLibrarySection } from "@/features/recipes/RecipeLibrarySection";
import { ManualRecipePanel } from "@/features/recipes/ManualRecipePanel";
import { PantryCoverageEditor } from "@/features/grocery/PantryCoverageEditor";
import { apiFetch } from "@/services/api";
import { Recipe } from "@/services/types";
import { GRAMS_PER_OUNCE } from "@/services/weightUnits";
import { useOfflineStatus } from "@/services/offlineStore";
import { Colors } from "@/components/theme";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-router", () => ({ useLocalSearchParams: () => ({ mode: "review" }) }));
jest.mock("@/components/Screen", () => ({ Screen: ({ header, children }: { header: React.ReactNode; children: React.ReactNode }) => <>{header}{children}</> }));
jest.mock("@/components/BrandLogo", () => ({ BrandLogo: () => null }));
jest.mock("@/features/onboarding/TourTarget", () => ({ TourTarget: jest.requireActual("react-native").View }));
jest.mock("@/features/recipes/RecipePhotoPicker", () => ({ RecipePhotoPicker: () => null }));
jest.mock("@/features/recipes/RecipeDetailSheet", () => ({ RecipeDetailSheet: () => null }));
jest.mock("@/features/recipes/AiRecipePanel", () => ({ AiRecipePanel: () => null }));
jest.mock("@/features/ingestion/UrlRecycleBinPanel", () => ({ UrlRecycleBinPanel: () => null }));
jest.mock("@/services/api", () => ({ apiFetch: jest.fn() }));

const request = jest.mocked(apiFetch);
function mount(child: React.ReactNode, preferences: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  client.setQueryData(["profile"], { notification_preferences: preferences });
  const screen = render(<QueryClientProvider client={client}>{child}</QueryClientProvider>);
  return { ...screen, client, close: () => { screen.unmount(); client.clear(); } };
}
beforeEach(() => {
  request.mockReset();
  onlineManager.setOnline(true);
  useOfflineStatus.setState({ edits: [], offline: false, syncing: false, storageError: "", noticeSince: null });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const testOnion = { id: "onion", display_name: "Red onion", quantity: 3, unit: null, category: "produce", is_checked: false, match_status: "search_link" };
function groceryFixture() {
  return { view: "recipe", items: [testOnion], recipe_groups: [
    { recipe_id: "tacos", recipe_name: "Tacos", items: [testOnion] },
    { recipe_id: "salad", recipe_name: "Salad", items: [testOnion] }
  ] };
}

test.each([false, true])("household entry keeps visible labels and examples, with optional amounts=%s", async withAmount => {
  request.mockImplementation(async path => path.endsWith("/grocery-lists/current") ? { items: [] } : {});
  const screen = mount(<GroceryScreen />);
  try {
    fireEvent.press(await screen.findByLabelText("Add"));
    for (const label of ["Item name", "Quantity (optional)", "Unit (optional)"]) expect(screen.getByText(label)).toBeTruthy();
    const fields = [
      ["Manual item name", "e.g. Paper towels"], ["Manual item quantity", "e.g. 2"], ["Manual item unit", "e.g. rolls"]
    ];
    for (const [label, example] of fields) {
      const input = screen.getByLabelText(label);
      expect(input.props.placeholder).toBe(example);
      expect(input.props.placeholderTextColor).toBe(Colors.muted);
      expect(StyleSheet.flatten(input.props.style).color).toBe(Colors.ink);
    }
    expect(screen.getByLabelText("Add household item")).toBeDisabled();
    fireEvent.changeText(screen.getByLabelText("Manual item name"), " Paper towels ");
    if (withAmount) {
      fireEvent.changeText(screen.getByLabelText("Manual item quantity"), "2");
      fireEvent.changeText(screen.getByLabelText("Manual item unit"), " rolls ");
    }
    fireEvent.press(screen.getByLabelText("Add household item"));
    await screen.findByText("Item added.");
    const call = request.mock.calls.find(([path, init]) => path.endsWith("/grocery-lists/current/items") && init?.method === "POST");
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ display_name: "Paper towels", quantity: withAmount ? 2 : null, unit: withAmount ? "rolls" : null, category: "household" });
  } finally { screen.close(); }
});

test("delayed grocery saves immediately update every recipe and rapid taps stay ordered", async () => {
  const first = deferred<{ status: string }>();
  const second = deferred<{ status: string }>();
  let writes = 0;
  request.mockImplementation(async (path, init) => {
    if (init?.method === "PATCH") return ++writes === 1 ? first.promise : second.promise;
    if (path.endsWith("/grocery-lists/current")) return groceryFixture();
    return {};
  });
  const screen = mount(<GroceryScreen />);
  try {
    await screen.findAllByRole("checkbox");
    act(() => {
      fireEvent.press(screen.getAllByRole("checkbox")[0]);
      fireEvent.press(screen.getAllByRole("checkbox")[0]);
      fireEvent.press(screen.getAllByRole("checkbox")[1]);
    });
    expect(screen.getAllByRole("checkbox").every(row => row.props.accessibilityState.checked)).toBe(true);
    expect(screen.getByText("0 left to grab")).toBeTruthy();
    await waitFor(() => expect(writes).toBe(1));
    act(() => screen.client.setQueryData(["grocery"], groceryFixture()));
    expect(screen.getAllByRole("checkbox").every(row => row.props.accessibilityState.checked)).toBe(true);
    await act(async () => first.resolve({ status: "saved_on_device" }));
    await waitFor(() => expect(writes).toBe(2));
    expect(screen.getAllByRole("checkbox").every(row => row.props.accessibilityState.checked)).toBe(true);
    await act(async () => second.resolve({ status: "saved_on_device" }));
    await waitFor(() => expect(writes).toBe(3));
    await waitFor(() => expect(screen.client.isMutating()).toBe(0));
    expect(request.mock.calls.filter(([, init]) => init?.method === "PATCH").map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { is_checked: true }, { is_checked: false }, { is_checked: true }
    ]);
    expect(request.mock.calls.filter(([path]) => path.endsWith("/grocery-lists/current"))).toHaveLength(1);
    expect(screen.client.getQueryData(["grocery"])).toMatchObject({ items: [{ is_checked: true }] });
  } finally { first.resolve({ status: "saved_on_device" }); second.resolve({ status: "saved_on_device" }); screen.close(); }
}, 20_000);

test("a failed grocery save rolls back and a subsequent tap can save normally", async () => {
  const failed = deferred<{ status: string }>();
  const saved = deferred<{ status: string }>();
  let writes = 0;
  request.mockImplementation(async (path, init) => {
    if (init?.method === "PATCH") return ++writes === 1 ? failed.promise : saved.promise;
    return path.endsWith("/grocery-lists/current") ? groceryFixture() : {};
  });
  const screen = mount(<GroceryScreen />);
  try {
    await screen.findAllByRole("checkbox");
    fireEvent.press(screen.getAllByRole("checkbox")[0]);
    expect(screen.getAllByRole("checkbox").every(row => row.props.accessibilityState.checked)).toBe(true);
    await waitFor(() => expect(writes).toBe(1));
    await act(async () => failed.reject(new Error("Disk full")));
    await screen.findByText("Disk full");
    expect(screen.getAllByRole("checkbox").every(row => !row.props.accessibilityState.checked)).toBe(true);
    fireEvent.press(screen.getAllByRole("checkbox")[0]);
    fireEvent.press(screen.getAllByRole("checkbox")[1]);
    await waitFor(() => expect(writes).toBe(2));
    expect(screen.getAllByRole("checkbox").every(row => !row.props.accessibilityState.checked)).toBe(true);
    await act(async () => saved.resolve({ status: "saved_on_device" }));
    await waitFor(() => expect(screen.client.isMutating()).toBe(0));
    expect(screen.getAllByRole("checkbox").every(row => !row.props.accessibilityState.checked)).toBe(true);
  } finally { failed.resolve({ status: "saved_on_device" }); saved.resolve({ status: "saved_on_device" }); screen.close(); }
});

test("an earlier failed save cannot roll back a newer pending checkbox choice", async () => {
  const failed = deferred<{ status: string }>();
  const saved = deferred<{ status: string }>();
  let writes = 0;
  request.mockImplementation(async (path, init) => init?.method === "PATCH" ? (++writes === 1 ? failed.promise : saved.promise) : path.endsWith("/grocery-lists/current") ? groceryFixture() : {});
  const screen = mount(<GroceryScreen />);
  try {
    await screen.findAllByRole("checkbox");
    act(() => {
      fireEvent.press(screen.getAllByRole("checkbox")[0]);
      fireEvent.press(screen.getAllByRole("checkbox")[0]);
      fireEvent.press(screen.getAllByRole("checkbox")[0]);
    });
    await waitFor(() => expect(writes).toBe(1));
    await act(async () => failed.reject(new Error("Disk full")));
    await waitFor(() => expect(writes).toBe(2));
    expect(screen.getAllByRole("checkbox").every(row => row.props.accessibilityState.checked)).toBe(true);
    await act(async () => saved.resolve({ status: "saved_on_device" }));
    await waitFor(() => expect(screen.client.isMutating()).toBe(0));
    expect(screen.getAllByRole("checkbox").every(row => row.props.accessibilityState.checked)).toBe(true);
  } finally { failed.resolve({ status: "saved_on_device" }); saved.resolve({ status: "saved_on_device" }); screen.close(); }
});

test("queued grocery changes survive stale refreshes and remain isolated to their group", async () => {
  request.mockImplementation(async path => path.endsWith("/grocery-lists/current") ? groceryFixture() : {});
  const screen = mount(<GroceryScreen />);
  try {
    await screen.findAllByRole("checkbox");
    act(() => useOfflineStatus.setState({ edits: [{ operation_id: "other", kind: "grocery_update", household_id: "family", target_id: "onion", values: { is_checked: true }, label: "Red onion" }] }));
    expect(screen.getAllByRole("checkbox").every(row => !row.props.accessibilityState.checked)).toBe(true);
    act(() => useOfflineStatus.setState({ edits: [{ operation_id: "local", kind: "grocery_update", target_id: "onion", values: { is_checked: true }, label: "Red onion", issue: "Changed on another device" }] }));
    act(() => screen.client.setQueryData(["grocery"], groceryFixture()));
    expect(screen.getAllByRole("checkbox").every(row => row.props.accessibilityState.checked)).toBe(true);
    act(() => useOfflineStatus.setState({ edits: [] }));
    expect(screen.getAllByRole("checkbox").every(row => !row.props.accessibilityState.checked)).toBe(true);
  } finally { screen.close(); }
});

test("a completed grocery write cannot recreate a cleared account cache", async () => {
  const saved = deferred<{ status: string }>();
  request.mockImplementation(async (path, init) => init?.method === "PATCH" ? saved.promise : path.endsWith("/grocery-lists/current") ? groceryFixture() : {});
  const screen = mount(<GroceryScreen />);
  try {
    await screen.findAllByRole("checkbox");
    fireEvent.press(screen.getAllByRole("checkbox")[0]);
    await waitFor(() => expect(request.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
    screen.unmount();
    screen.client.clear();
    await act(async () => saved.resolve({ status: "saved_on_device" }));
    expect(screen.client.getQueryData(["grocery"])).toBeUndefined();
  } finally { saved.resolve({ status: "saved_on_device" }); screen.client.clear(); }
});

test("offline checkbox taps persist locally instead of being paused by the query network manager", async () => {
  request.mockImplementation(async (path, init) => init?.method === "PATCH" ? { status: "saved_on_device" } : path.endsWith("/grocery-lists/current") ? groceryFixture() : {});
  const screen = mount(<GroceryScreen />);
  try {
    await screen.findAllByRole("checkbox");
    act(() => onlineManager.setOnline(false));
    fireEvent.press(screen.getAllByRole("checkbox")[0]);
    expect(screen.getAllByRole("checkbox").every(row => row.props.accessibilityState.checked)).toBe(true);
    await waitFor(() => expect(request).toHaveBeenCalledWith("/api/v1/grocery-lists/items/onion", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ is_checked: true }) })));
    await waitFor(() => expect(screen.client.isMutating()).toBe(0));
    expect(screen.client.getQueryData(["grocery"])).toMatchObject({ items: [{ is_checked: true }] });
  } finally { screen.close(); onlineManager.setOnline(true); }
});

test("grocery groups start expanded, collapse individually and share checks and pantry actions", async () => {
  let onion = { id: "onion", display_name: "Red onion", quantity: 3, unit: null, category: "produce", is_checked: false, match_status: "search_link" };
  let available = true;
  const pantry = [{ id: "pantry", normalized_name: "red onion", category: "produce", coverage_mode: "enough" }];
  request.mockImplementation(async (path, init) => {
    if (path === "/api/v1/grocery-lists/items/onion/pantry") { available = false; return { id: "pantry" }; }
    if (path === "/api/v1/grocery-lists/pantry/pantry" && init?.method === "DELETE") { available = true; return {}; }
    if (path === "/api/v1/grocery-lists/items/onion") { onion = { ...onion, ...JSON.parse(String(init?.body)) }; return {}; }
    if (path === "/api/v1/grocery-lists/pantry") return available ? [] : pantry;
    if (path === "/api/v1/grocery-lists/current") return {
      items: [available ? onion : { ...onion, quantity: 0, required_quantity: 3, is_checked: true, pantry_covered: true }], pantry_coverage_version: 1,
      recipe_groups: [
        { recipe_id: "tacos", recipe_name: "Tacos", items: [{ ...onion, is_checked: false, recipe_quantity: 2, recipe_count: 2 }] },
        { recipe_id: "salad", recipe_name: "Salad", items: [{ ...onion, is_checked: false, recipe_quantity: 1, recipe_count: 2 }] }
      ]
    };
    return {};
  });
  const screen = mount(<GroceryScreen />);
  try {
    await screen.findByText("Produce");
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.press(screen.getByLabelText("Recipe"));
    await screen.findByText("Recipe: 2");
    expect(screen.getByText("Recipe: 1")).toBeTruthy();
    expect(screen.getAllByText("3")).toHaveLength(2);
    expect(screen.queryByText(/search_link/)).toBeNull();
    fireEvent.press(screen.getByLabelText("Collapse Tacos"));
    expect(screen.queryByText("Recipe: 2")).toBeNull();
    expect(screen.getByText("Recipe: 1")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Expand Tacos"));
    expect(StyleSheet.flatten(screen.getAllByRole("checkbox")[0].props.style)).toMatchObject({ width: 44, minHeight: 44 });
    fireEvent.press(screen.getAllByRole("checkbox")[0]);
    await waitFor(() => expect(screen.getAllByRole("checkbox").every(item => item.props.accessibilityState.checked)).toBe(true));
    fireEvent.press(screen.getAllByRole("checkbox")[1]);
    await waitFor(() => expect(screen.client.isMutating()).toBe(0));
    expect(screen.getByText("1 left to grab")).toBeTruthy();
    fireEvent.press(screen.getAllByLabelText("Put Red onion in pantry")[1]);
    expect(request.mock.calls.some(([path]) => path.endsWith("/onion/pantry"))).toBe(false);
    fireEvent.press(screen.getByLabelText("Have enough for this week"));
    await screen.findByText("Covered for this week's meals.");
    expect(screen.getAllByText("In pantry")).toHaveLength(2);
    for (const row of screen.getAllByText("Red onion")) expect(row).toHaveStyle({ textDecorationLine: "line-through" });
    for (const box of screen.getAllByRole("checkbox")) {
      expect(box).toBeChecked();
      expect(box).toBeDisabled();
    }
    expect(screen.getByText("0 left to grab")).toBeTruthy();
    expect(screen.client.getQueryData(["pantry"])).toEqual(pantry);
    expect(request).toHaveBeenCalledWith("/api/v1/grocery-lists/items/onion/pantry", expect.objectContaining({ method: "POST" }));
    const payload = JSON.parse(String(request.mock.calls.find(([path]) => path.endsWith("/onion/pantry"))?.[1]?.body));
    expect(payload.coverage_mode).toBe("enough");
    fireEvent.press(screen.getByLabelText("Pantry"));
    expect(screen.queryByLabelText("Pantry item")).toBeNull();
    expect(screen.queryByLabelText("Add")).toBeNull();
    fireEvent.press(screen.getByLabelText("Remove red onion from pantry"));
    await screen.findByText("No items in the pantry yet.");
    fireEvent.press(screen.getByLabelText("List"));
    await screen.findByText("1 left to grab");
    expect(screen.getAllByText("3")).toHaveLength(2);
    for (const box of screen.getAllByRole("checkbox")) expect(box).not.toBeChecked();
  } finally { screen.close(); }
}, 20_000);

test("ignored feedback stays collapsed until opened, retains warnings and can be restored", async () => {
  const recipe: Recipe = { id: "shake", name: "Protein shake", servings: 1, meal_type: "snack", difficulty: "easy", source_type: "manual", validation_status: "approved", validation_warnings: ["Ingredients not added", "Instructions not added"], duplicate_status: "new", image_status: "missing", ingredients: [], instructions: [], tags: [], is_favorite: false, is_hidden: false, feedback_ignored: false };
  request.mockImplementation(async (path, init) => {
    if (path.endsWith("/feedback-preference")) { recipe.feedback_ignored = JSON.parse(String(init?.body)).ignored; return { ...recipe }; }
    if (path.startsWith("/api/v1/recipes?")) return [{ ...recipe }];
    return [];
  });
  const screen = mount(<RecipesScreen />);
  try {
    await screen.findByLabelText("Select Protein shake");
    expect(screen.queryByLabelText("Ignore feedback for Protein shake")).toBeNull();
    expect(screen.queryByLabelText("Complete review for Protein shake")).toBeNull();
    fireEvent.press(screen.getByLabelText("Select Protein shake"));
    fireEvent.press(screen.getByLabelText("Ignore selected"));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/api/v1/recipes/shake/feedback-preference", expect.objectContaining({ method: "PUT", body: JSON.stringify({ ignored: true }) })));
    await screen.findByText("Feedback ignored. Recipes stay in your library.");
    await waitFor(() => expect(screen.queryByText("Ingredients not added")).toBeNull());
    expect(screen.getByLabelText("Ignored feedback").props.accessibilityState.expanded).toBe(false);
    fireEvent.press(screen.getByLabelText("Ignored feedback"));
    expect(screen.getByText("Ingredients not added")).toBeTruthy();
    expect(screen.getByText("Instructions not added")).toBeTruthy();
    expect(screen.queryByLabelText("Complete review for Protein shake")).toBeNull();
    fireEvent.press(screen.getByLabelText("Review again Protein shake"));
    await screen.findByLabelText("Select Protein shake");
    expect(request.mock.calls.filter(([path]) => path.endsWith("/feedback-preference")).map(([, init]) => JSON.parse(String(init?.body)))).toEqual([{ ignored: true }, { ignored: false }]);
  } finally { screen.close(); }
});

test("manual recipe can save with only its title and default servings", async () => {
  request.mockResolvedValue({ id: "saved" });
  const screen = mount(<ManualRecipePanel />);
  try {
    fireEvent.changeText(screen.getByLabelText("Recipe name"), "Quick shake");
    expect(screen.getByLabelText("Save recipe").props.accessibilityState.disabled).toBe(false);
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await screen.findByText("Recipe saved. It is ready for planning.");
    const payload = JSON.parse(String(request.mock.calls[0][1]?.body));
    expect(payload).toMatchObject({ name: "Quick shake", ingredients: [], instructions: [], servings: 4, accept_placeholder_photo: true });
  } finally { screen.close(); }
});

test("multiple reviews complete together, retain feedback, and can be reopened", async () => {
  const recipes: Recipe[] = ["Soup", "Shake"].map((name, index) => ({ id: String(index), name,
    servings: 1, meal_type: "snack", difficulty: "easy", source_type: "manual", validation_status: "approved",
    validation_warnings: ["Photo missing; placeholder accepted"], duplicate_status: "new", image_status: "missing",
    ingredients: [], instructions: [], tags: [], is_favorite: false, is_hidden: false }));
  request.mockImplementation(async (path, init) => {
    if (path.endsWith("/feedback-preferences")) {
      const payload = JSON.parse(String(init?.body));
      recipes.filter(recipe => payload.recipe_ids.includes(recipe.id)).forEach(recipe => { recipe.feedback_completed = payload.action === "complete"; recipe.feedback_ignored = payload.action === "ignore"; });
      return recipes.map(recipe => ({ ...recipe }));
    }
    if (path.endsWith("/feedback-preference")) { recipes[0].feedback_completed = false; return { ...recipes[0] }; }
    if (path.startsWith("/api/v1/recipes?")) return recipes.map(recipe => ({ ...recipe }));
    return [];
  });
  const screen = mount(<RecipesScreen />);
  try {
    await screen.findByLabelText("Select Soup");
    expect(screen.queryAllByLabelText(/^Complete review for /)).toHaveLength(0);
    expect(screen.queryAllByLabelText(/^Ignore feedback for /)).toHaveLength(0);
    fireEvent.press(screen.getByLabelText("Select Soup"));
    fireEvent.press(screen.getByLabelText("Select Shake"));
    expect(screen.getByLabelText("Select Soup").props.accessibilityState.checked).toBe(true);
    fireEvent.press(screen.getByLabelText("Complete (2)"));
    await screen.findByText("Review completed.");
    await waitFor(() => expect(screen.queryByLabelText("Select Soup")).toBeNull());
    const call = request.mock.calls.find(([path]) => path.endsWith("/feedback-preferences"))!;
    expect(JSON.parse(String(call[1]?.body))).toEqual({ recipe_ids: ["0", "1"], action: "complete" });
    expect(screen.getByLabelText("Completed reviews").props.accessibilityState.expanded).toBe(false);
    expect(screen.queryByText("Photo missing; placeholder accepted")).toBeNull();
    fireEvent.press(screen.getByLabelText("Completed reviews"));
    expect(screen.getAllByText("Photo missing; placeholder accepted")).toHaveLength(2);
    expect(screen.queryAllByLabelText(/^Complete review for /)).toHaveLength(0);
    fireEvent.press(screen.getByLabelText("Review again Soup"));
    await screen.findByLabelText("Select Soup");
  } finally { screen.close(); }
});

test("selection toolbar clears and ignores multiple reviews without per-recipe actions", async () => {
  const recipes: Recipe[] = ["Soup", "Shake"].map((name, index) => ({ id: String(index), name,
    servings: 1, meal_type: "snack", difficulty: "easy", source_type: "manual", validation_status: "approved",
    validation_warnings: ["Ingredients not added"], duplicate_status: "new", image_status: "missing",
    ingredients: [], instructions: [], tags: [], is_favorite: false, is_hidden: false }));
  request.mockImplementation(async (path, init) => {
    if (path.endsWith("/feedback-preferences")) {
      const payload = JSON.parse(String(init?.body));
      recipes.filter(recipe => payload.recipe_ids.includes(recipe.id)).forEach(recipe => { recipe.feedback_ignored = payload.action === "ignore"; });
      return recipes.map(recipe => ({ ...recipe }));
    }
    if (path.startsWith("/api/v1/recipes?")) return recipes.map(recipe => ({ ...recipe }));
    return [];
  });
  const screen = mount(<RecipesScreen />);
  try {
    await screen.findByLabelText("Select shown");
    fireEvent.press(screen.getByLabelText("Select shown"));
    expect(screen.getByLabelText("Complete (2)")).toBeTruthy();
    expect(screen.getByLabelText("Ignore selected")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Clear selection"));
    expect(screen.getByLabelText("Select Soup").props.accessibilityState.checked).toBe(false);
    expect(screen.getByLabelText("Select Shake").props.accessibilityState.checked).toBe(false);
    expect(screen.queryByLabelText("Ignore selected")).toBeNull();
    expect(request.mock.calls.every(([, init]) => !init?.method)).toBe(true);
    fireEvent.press(screen.getByLabelText("Select shown"));
    fireEvent.press(screen.getByLabelText("Ignore selected"));
    await screen.findByText("Feedback ignored. Recipes stay in your library.");
    await waitFor(() => expect(screen.queryByLabelText("Select Soup")).toBeNull());
    const call = request.mock.calls.find(([path]) => path.endsWith("/feedback-preferences"))!;
    expect(JSON.parse(String(call[1]?.body))).toEqual({ recipe_ids: ["0", "1"], action: "ignore" });
    expect(screen.getByLabelText("Ignored feedback").props.accessibilityState.expanded).toBe(false);
    fireEvent.press(screen.getByLabelText("Ignored feedback"));
    expect(screen.getAllByText("Ingredients not added")).toHaveLength(2);
    expect(screen.queryAllByLabelText(/^Complete review for /)).toHaveLength(0);
    expect(screen.queryAllByLabelText(/^Ignore feedback for /)).toHaveLength(0);
    expect(screen.getByLabelText("Review again Soup")).toBeTruthy();
  } finally { screen.close(); }
});

test("failed bulk review preserves selection and search clears it", async () => {
  const recipe = { id: "one", name: "Soup", validation_status: "approved", validation_warnings: ["Missing photo"], duplicate_status: "new", image_status: "missing" };
  request.mockImplementation(async path => {
    if (path.endsWith("/feedback-preferences")) throw new Error("Please retry review");
    if (path.startsWith("/api/v1/recipes?")) return [recipe];
    return [];
  });
  const screen = mount(<RecipesScreen />);
  try {
    await screen.findByLabelText("Select shown");
    fireEvent.press(screen.getByLabelText("Select shown"));
    fireEvent.press(screen.getByLabelText("Complete (1)"));
    await screen.findByText("Please retry review");
    expect(screen.getByLabelText("Select Soup").props.accessibilityState.checked).toBe(true);
    fireEvent.changeText(screen.getByLabelText("Search recipes"), "Soup");
    await waitFor(() => expect(screen.queryByLabelText("Complete (1)")).toBeNull());
  } finally { screen.close(); }
});

test("partial pantry coverage sends an explicit amount and never assumes full coverage", async () => {
  request.mockResolvedValue({ id: "pantry" });
  const saved = jest.fn();
  const screen = mount(<PantryCoverageEditor selection={{ itemId: "onion", name: "Red onion", normalizedName: "red onion", category: "produce", requiredQuantity: 3 }} onClose={jest.fn()} onSaved={saved} />);
  try {
    expect(screen.getByLabelText("Save amount").props.accessibilityState.disabled).toBe(true);
    fireEvent.changeText(screen.getByLabelText("On-hand quantity"), "-1");
    expect(screen.getByLabelText("Save amount").props.accessibilityState.disabled).toBe(true);
    fireEvent.changeText(screen.getByLabelText("On-hand quantity"), "1");
    fireEvent.press(screen.getByLabelText("Save amount"));
    await waitFor(() => expect(saved).toHaveBeenCalledWith("quantity"));
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject({ coverage_mode: "quantity", quantity: 1, unit: "each" });
  } finally { screen.close(); }
});

test("an older API cannot silently treat partial stock as full pantry coverage", async () => {
  request.mockImplementation(async path => path.endsWith("/current") ? { items: [{ id: "onion", display_name: "Red onion", quantity: 3, category: "produce", is_checked: false, match_status: "search_link" }] } : []);
  const screen = mount(<GroceryScreen />);
  try {
    await screen.findByLabelText("Put Red onion in pantry");
    expect(screen.getByLabelText("Put Red onion in pantry").props.accessibilityState.disabled).toBe(true);
    fireEvent.press(screen.getByLabelText("Put Red onion in pantry"));
    expect(screen.queryByLabelText("Have enough for this week")).toBeNull();
  } finally { screen.close(); }
});

test("grocery ounce display and quantity steps retain the ingredient's stored grams", async () => {
  const rice = { id: "rice", display_name: "Rice", quantity: 100, unit: "g", category: "pantry", is_checked: false, match_status: "search_link" };
  const milk = { ...rice, id: "milk", display_name: "Milk", quantity: 2, unit: "cups" };
  request.mockImplementation(async path => path.endsWith("/current") ? { items: [rice, milk] } : []);
  const screen = mount(<GroceryScreen />);
  try {
    await screen.findByText("100 g");
    act(() => screen.client.setQueryData(["profile"], { notification_preferences: { ingredient_weight_unit: "oz" } }));
    await screen.findByText("3.527 oz");
    expect(screen.getByText("2 cups")).toBeTruthy();
    expect(request.mock.calls.every(([, init]) => !init?.method)).toBe(true);
    fireEvent.press(screen.getByLabelText("Edit Rice"));
    fireEvent.press(screen.getByLabelText("Increase Rice quantity"));
    await waitFor(() => expect(request.mock.calls.some(([path]) => path.endsWith("/items/rice"))).toBe(true));
    const payload = JSON.parse(String(request.mock.calls.find(([path]) => path.endsWith("/items/rice"))![1]?.body));
    expect(payload.quantity).toBeCloseTo(100 + GRAMS_PER_OUNCE, 8);
    expect(payload.unit).toBeUndefined();
    act(() => screen.client.setQueryData(["profile"], { notification_preferences: { ingredient_weight_unit: "g" } }));
    await screen.findByText("100 g");
    expect(screen.queryByText("As added")).toBeNull();
  } finally { screen.close(); }
});

test("pantry ounce entry converts back to the existing grocery weight unit", async () => {
  request.mockResolvedValue({ id: "pantry" });
  const saved = jest.fn();
  const screen = mount(<PantryCoverageEditor selection={{ itemId: "rice", name: "Rice", normalizedName: "rice", category: "pantry", requiredQuantity: 100, unit: "g" }} onClose={jest.fn()} onSaved={saved} />, { ingredient_weight_unit: "oz" });
  try {
    expect(screen.queryByText("As added")).toBeNull();
    expect(screen.getByLabelText("Pantry unit").props.value).toBe("oz");
    expect(screen.getByLabelText("Pantry unit").props.editable).toBe(false);
    fireEvent.changeText(screen.getByLabelText("On-hand quantity"), "2");
    fireEvent.press(screen.getByLabelText("Save amount"));
    await waitFor(() => expect(saved).toHaveBeenCalledWith("quantity"));
    const payload = JSON.parse(String(request.mock.calls[0][1]?.body));
    expect(payload.unit).toBe("g");
    expect(payload.quantity).toBe(2 * GRAMS_PER_OUNCE);
  } finally { screen.close(); }
});


test.each(["view", "none"])("group grocery access %s blocks edits and hides restricted lists", async access => {
  request.mockImplementation(async path => {
    if (path === "/api/v1/households/current") return { id: "family", name: "Home", current_user_role: "member", grocery_access: access };
    if (path.endsWith("grocery-lists/current")) return { items: [{ ...testOnion, retailer_search_url: "https://www.walmart.com/search?q=onion" }] };
    return [];
  });
  const screen = mount(<GroceryScreen />);
  try {
    if (access === "none") {
      await screen.findByText(/access is off/);
      expect(request.mock.calls.some(([path]) => path.includes("grocery-lists"))).toBe(false);
    } else {
      await screen.findByLabelText("Search Walmart for Red onion");
      expect(screen.getByRole("checkbox", { name: "Red onion" })).toBeDisabled();
      expect(screen.queryByLabelText("Put Red onion in pantry")).toBeNull();
    }
    expect(screen.queryByLabelText("Regenerate groceries")).toBeNull();
    expect(screen.queryByLabelText("Add")).toBeNull();
  } finally { screen.close(); }
});

test.each(["add", "remove"])("batch %s tags only submits selected, editable recipes", async action => {
  const recipes = ["Soup", "Wrap", "Shared"].map(name => ({ id: name, name, can_edit: name !== "Shared", tags: ["quick"] }));
  request.mockImplementation(async path => path.endsWith("/tags") ? { changed: 2 } : recipes);
  const screen = mount(<RecipeLibrarySection collection="library" q="" onOpen={jest.fn()} onActions={jest.fn()} />);
  try {
    fireEvent.press(await screen.findByLabelText("Tag recipes"));
    expect(screen.queryByLabelText("Select Shared")).toBeNull();
    fireEvent.press(screen.getByLabelText("Select Soup"));
    fireEvent.press(screen.getByLabelText("Select Wrap"));
    if (action === "remove") {
      fireEvent.press(screen.getByLabelText("Remove tags"));
      fireEvent.press(screen.getByLabelText("quick"));
    } else fireEvent.changeText(screen.getByLabelText("Recipe tags"), "Weeknight, weeknight");
    fireEvent.press(screen.getByLabelText("Apply changes"));
    await screen.findByText("Tags updated on 2 recipes.");
    expect(request).toHaveBeenCalledWith("/api/v1/recipes/tags", { method: "PATCH", body: JSON.stringify({
      action, tags: [action === "add" ? "weeknight" : "quick"], recipe_ids: ["Soup", "Wrap"]
    }) });
  } finally { screen.close(); }
});
