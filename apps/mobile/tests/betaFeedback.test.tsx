import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { Keyboard, KeyboardAvoidingView, Platform, Text } from "react-native";
import { KeyboardFormView } from "@/components/KeyboardFormView";
import { VerificationEmailButton } from "@/features/settings/VerificationEmailButton";
import { RecipeDifficultySettings } from "@/features/preferences/RecipeDifficultySettings";
import { RecipeDetailSheet } from "@/features/recipes/RecipeDetailSheet";
import { ManualRecipePanel } from "@/features/recipes/ManualRecipePanel";
import { CUSTOM_DIFFICULTY, difficultyOptions } from "@/services/recipeDifficulties";
import { apiFetch } from "@/services/api";
import { Household, Recipe } from "@/services/types";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("@/services/api", () => ({ apiFetch: jest.fn() }));
jest.mock("@/features/recipes/RecipePhotoEditor", () => ({ RecipePhotoEditor: () => null }));
jest.mock("@/features/recipes/RecipeNutritionPanel", () => ({ RecipeNutritionPanel: () => null }));
jest.mock("@/features/recipes/RecipePhotoPicker", () => ({ RecipePhotoPicker: () => null }));
const request = jest.mocked(apiFetch);
const group = { id: "group", name: "Our kitchen", is_personal: false, current_user_role: "owner" } as Household;
const recipe = { id: "recipe", name: "Soup", servings: 2, difficulty: "easy", ingredients: [], instructions: [], tags: [], validation_status: "approved" } as unknown as Recipe;
function mount(element: React.ReactNode, household = group) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  client.setQueryData(["household"], household);
  client.setQueryData(["profile"], { notification_preferences: {} });
  const screen = render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  return { ...screen, client, close: () => { screen.unmount(); client.clear(); } };
}
beforeEach(() => request.mockReset().mockResolvedValue({}));
afterEach(() => jest.restoreAllMocks());

test.each(["owner", "member"])("recipe planning targets the active group for %s", async role => {
  const screen = mount(<RecipeDetailSheet recipe={recipe} visible onClose={jest.fn()} />, { ...group, current_user_role: role as "owner" | "member" });
  try {
    fireEvent.press(screen.getByText(role === "owner" ? "Plan for group" : "Propose recipe"));
    const endpoint = `/api/v1/households/group/${role === "owner" ? "weekly-plans/current/slots" : "proposals"}`;
    await waitFor(() => expect(request).toHaveBeenCalledWith(endpoint, expect.objectContaining({ method: "POST", body: JSON.stringify({ recipe_id: "recipe" }) })));
    expect(request.mock.calls.some(([path]) => path === "/api/v1/recipes/swipes")).toBe(false);
    await screen.findByText(role === "owner" ? "Added to the group week." : "Recipe proposed to the group.");
  } finally { screen.close(); }
});

test("group failures never fall back to the personal plan", async () => {
  request.mockRejectedValue(new Error("Recipe is not in this group's library."));
  const screen = mount(<RecipeDetailSheet recipe={recipe} visible onClose={jest.fn()} />);
  try {
    fireEvent.press(screen.getByText("Plan for group"));
    await screen.findByText("Recipe is not in this group's library.");
    expect(request.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  } finally { screen.close(); }
});

test("sharing a private recipe for group planning requires a separate explicit action", async () => {
  request.mockRejectedValueOnce(Object.assign(new Error("Recipe is not in this group's library."), { status: 404 }));
  const screen = mount(<RecipeDetailSheet recipe={{ ...recipe, can_edit: true }} visible onClose={jest.fn()} />);
  try {
    fireEvent.press(screen.getByText("Plan for group"));
    await screen.findByText("Share and plan");
    expect(request.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    fireEvent.press(screen.getByLabelText("Share and plan"));
    await screen.findByText("Added to the group week.");
    expect(request.mock.calls.filter(([, init]) => init?.method === "POST").map(([path]) => path)).toEqual([
      "/api/v1/households/group/weekly-plans/current/slots", "/api/v1/households/group/recipes", "/api/v1/households/group/weekly-plans/current/slots"
    ]);
  } finally { screen.close(); }
});

test.each([
  [{ status: "sent", sent: true }, "Verification email sent. Check your inbox or spam folder."],
  [{ status: "delivery_failed", sent: false }, "Couldn't send the email. Try again."],
  [{ status: "already_verified", sent: false }, "Your email is already verified."],
])("verification feedback remains adjacent and truthful (%s)", async (result, message) => {
  let finish!: (value: unknown) => void;
  request.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const screen = mount(<VerificationEmailButton />);
  try {
    fireEvent.press(screen.getByLabelText("Resend verification"));
    await screen.findByText("Sending verification email...");
    expect(screen.getByLabelText("Resend verification").props.accessibilityState.disabled).toBe(true);
    await act(async () => finish(result));
    await screen.findByText(message);
    expect(screen.queryByText("Sending verification email...")).toBeNull();
  } finally { screen.close(); }
});

test("verification network errors are visible and retryable", async () => {
  request.mockRejectedValue(new Error("Connection unavailable. Try again."));
  const screen = mount(<VerificationEmailButton />);
  try {
    fireEvent.press(screen.getByLabelText("Resend verification"));
    await screen.findByText("Connection unavailable. Try again.");
    expect(screen.getByLabelText("Resend verification").props.accessibilityState.disabled).toBe(false);
  } finally { screen.close(); }
});

test("difficulty offers a generic Custom choice without preloaded example labels", async () => {
  expect(difficultyOptions().map(item => item.label)).toEqual(["Easy", "Medium", "Hard", "Custom"]);
  expect(difficultyOptions({ notification_preferences: { recipe_difficulties: ["Weekend", "Custom"] } }).map(item => item.value)).toEqual(["easy", "medium", "hard", "Weekend", CUSTOM_DIFFICULTY]);
  request.mockImplementation(async (_path, init) => init?.method === "PUT" ? JSON.parse(String(init.body)) : { notification_preferences: { existing: true } });
  const screen = mount(<RecipeDifficultySettings />);
  try {
    fireEvent.changeText(screen.getByLabelText("Custom difficulty"), "Weekend");
    fireEvent.press(screen.getByLabelText("Add difficulty"));
    await screen.findByText("Weekend");
    const save = request.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(String(save?.[1]?.body)).notification_preferences).toEqual({ existing: true, recipe_difficulties: ["Weekend"] });
    await waitFor(() => expect(screen.getByLabelText("Remove difficulty Weekend")).toBeEnabled());
    fireEvent.press(screen.getByLabelText("Remove difficulty Weekend"));
    await waitFor(() => expect(request.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(2));
    await waitFor(() => expect(screen.client.getQueryData(["profile"])).toMatchObject({ notification_preferences: { recipe_difficulties: [] } }));
    await waitFor(() => expect(screen.queryByText("Weekend")).toBeNull());
  } finally { screen.close(); }
});

test("the recipe form uses a difficulty menu and preserves older custom values", async () => {
  request.mockResolvedValue({ ...recipe, can_edit: true });
  const screen = mount(<ManualRecipePanel initialRecipe={{ ...recipe, difficulty: "Expert", can_edit: true }} />);
  try {
    expect(screen.getByLabelText("Custom difficulty").props.value).toBe("Expert");
    fireEvent.press(screen.getByLabelText("Difficulty: Custom"));
    fireEvent.press(screen.getByRole("radio", { name: "Medium" }));
    expect(screen.getByLabelText("Difficulty: Medium")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await waitFor(() => expect(request).toHaveBeenCalledWith("/api/v1/recipes/recipe", expect.objectContaining({ method: "PUT" })));
    expect(JSON.parse(String(request.mock.calls.find(([, init]) => init?.method === "PUT")?.[1]?.body)).difficulty).toBe("medium");
  } finally { screen.close(); }
});

test.each(["", "   ", "x".repeat(33)])("an invalid custom difficulty is blocked on Save (%s)", async value => {
  const screen = mount(<ManualRecipePanel initialRecipe={{ ...recipe, can_edit: true }} />);
  try {
    expect(screen.queryByLabelText("Custom difficulty")).toBeNull();
    fireEvent.press(screen.getByLabelText("Difficulty: Easy"));
    fireEvent.press(screen.getByRole("radio", { name: "Custom" }));
    expect(screen.getByLabelText("Custom difficulty").props.placeholder).toBe("Enter difficulty");
    expect(screen.getByLabelText("Custom difficulty").props.maxLength).toBe(32);
    expect(screen.queryByText("Use 1-32 characters.")).toBeNull();
    fireEvent.changeText(screen.getByLabelText("Custom difficulty"), value);
    fireEvent.press(screen.getByLabelText("Save recipe"));
    expect(screen.getByText("Use 1-32 characters.")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  } finally { screen.close(); }
});

test("a new recipe saves custom text, not the menu marker, then resets the field", async () => {
  request.mockResolvedValue(recipe);
  const screen = mount(<ManualRecipePanel />);
  try {
    fireEvent.changeText(screen.getByLabelText("Recipe name"), "My soup");
    fireEvent.press(screen.getByLabelText("Difficulty: Easy"));
    fireEvent.press(screen.getByRole("radio", { name: "Custom" }));
    fireEvent.changeText(screen.getByLabelText("Custom difficulty"), "  My own level  ");
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await screen.findByText("Recipe saved. It is ready for planning.");
    const payload = JSON.parse(String(request.mock.calls.find(([path]) => path === "/api/v1/recipes")?.[1]?.body));
    expect(payload.difficulty).toBe("My own level");
    expect(screen.getByLabelText("Difficulty: Easy")).toBeTruthy();
    expect(screen.queryByLabelText("Custom difficulty")).toBeNull();
    expect(request.mock.calls.some(([path, init]) => path === "/api/v1/profile" && init?.method === "PUT")).toBe(false);
  } finally { screen.close(); }
});

test("editing a recipe preserves an existing free-text difficulty", async () => {
  request.mockResolvedValue({ ...recipe, difficulty: "Expert", can_edit: true });
  const screen = mount(<ManualRecipePanel initialRecipe={{ ...recipe, difficulty: "Expert", can_edit: true }} />);
  try {
    expect(screen.getByLabelText("Difficulty: Custom")).toBeTruthy();
    expect(screen.getByLabelText("Custom difficulty").props.value).toBe("Expert");
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await screen.findByText("Recipe updated.");
    expect(JSON.parse(String(request.mock.calls.find(([, init]) => init?.method === "PUT")?.[1]?.body)).difficulty).toBe("Expert");
  } finally { screen.close(); }
});

test("switching modes preserves the custom draft and accepts 32 characters", async () => {
  request.mockResolvedValue({ ...recipe, can_edit: true });
  const screen = mount(<ManualRecipePanel initialRecipe={{ ...recipe, can_edit: true }} />);
  try {
    fireEvent.press(screen.getByLabelText("Difficulty: Easy"));
    fireEvent.press(screen.getByRole("radio", { name: "Custom" }));
    fireEvent.changeText(screen.getByLabelText("Custom difficulty"), "x".repeat(32));
    fireEvent.press(screen.getByLabelText("Difficulty: Custom"));
    fireEvent.press(screen.getByRole("radio", { name: "Medium" }));
    expect(screen.queryByLabelText("Custom difficulty")).toBeNull();
    fireEvent.press(screen.getByLabelText("Difficulty: Medium"));
    fireEvent.press(screen.getByRole("radio", { name: "Custom" }));
    expect(screen.getByLabelText("Custom difficulty").props.value).toBe("x".repeat(32));
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await screen.findByText("Recipe updated.");
    expect(JSON.parse(String(request.mock.calls.find(([, init]) => init?.method === "PUT")?.[1]?.body)).difficulty).toBe("x".repeat(32));
  } finally { screen.close(); }
});

test("keyboard-safe containers expose a dismiss control for numeric and multiline input", () => {
  const callbacks: Record<string, () => void> = {}, remove = jest.fn();
  jest.spyOn(Keyboard, "addListener").mockImplementation((event, callback) => { callbacks[event] = callback as () => void; return { remove }; });
  const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
  const screen = render(<KeyboardFormView><Text>Form</Text></KeyboardFormView>);
  try {
    expect(screen.queryByLabelText("Dismiss keyboard")).toBeNull();
    act(() => callbacks.keyboardDidShow());
    if (Platform.OS !== "web") {
      fireEvent.press(screen.getByLabelText("Dismiss keyboard"));
      expect(dismiss).toHaveBeenCalledTimes(1);
      expect(screen.UNSAFE_getByType(KeyboardAvoidingView).props.enabled).toBe(true);
    }
    act(() => callbacks.keyboardDidHide());
    expect(screen.queryByLabelText("Dismiss keyboard")).toBeNull();
  } finally { screen.unmount(); }
  expect(remove).toHaveBeenCalledTimes(jest.mocked(Keyboard.addListener).mock.calls.length);
});
