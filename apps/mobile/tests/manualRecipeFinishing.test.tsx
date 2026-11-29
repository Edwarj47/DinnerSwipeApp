import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { ManualRecipePanel } from "@/features/recipes/ManualRecipePanel";
import { AiRecipeJob } from "@/features/recipes/aiRecipeTypes";
import { hasRecipeFeedback, recipeFinishingTouches } from "@/features/recipes/recipeFeedback";
import { apiFetch } from "@/services/api";
import { Recipe } from "@/services/types";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("@/services/api", () => ({ apiFetch: jest.fn() }));
jest.mock("@/features/recipes/RecipePhotoPicker", () => ({ RecipePhotoPicker: () => null }));

const request = jest.mocked(apiFetch);
const warning = "Enter a name and use 1-30 servings.";
const recipe: Recipe = {
  id: "new-recipe", name: "Quick shake", servings: 4, difficulty: "easy", meal_type: "beverages", source_type: "manual",
  validation_status: "approved", validation_warnings: ["Ingredients not added", "Instructions not added", "Photo missing; placeholder accepted", "Missing timing information"],
  duplicate_status: "new", image_status: "missing", ingredients: [], instructions: [], tags: [],
  can_edit: true, is_favorite: false, is_hidden: false
};

function setup(initialDraft?: AiRecipeJob) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  client.setQueryData(["profile"], { notification_preferences: {} });
  const saved = jest.fn();
  const screen = render(<QueryClientProvider client={client}><ManualRecipePanel initialDraft={initialDraft} onSaved={saved} /></QueryClientProvider>);
  return { ...screen, saved, close: () => { screen.unmount(); client.clear(); } };
}

beforeEach(() => {
  request.mockReset().mockImplementation(async path => path.endsWith("/feedback-preferences")
    ? [{ ...recipe, feedback_completed: true }] : recipe);
});

async function saveRecipe(screen: ReturnType<typeof setup>) {
  fireEvent.changeText(screen.getByLabelText("Recipe name"), recipe.name);
  fireEvent.press(screen.getByLabelText("Save recipe"));
  await screen.findByText("Finishing touches");
  await waitFor(() => expect(screen.getByLabelText("Complete anyway")).toBeEnabled());
}

test("pristine and successfully reset forms do not show a required-field error", async () => {
  request.mockResolvedValue({ ...recipe, validation_warnings: [], image_status: "validated" });
  const screen = setup();
  try {
    expect(screen.queryByText(warning)).toBeNull();
    expect(screen.getByLabelText("Save recipe")).toBeEnabled();
    fireEvent.changeText(screen.getByLabelText("Recipe name"), recipe.name);
    fireEvent(screen.getByLabelText("Recipe name"), "blur");
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await screen.findByText("Recipe saved. It is ready for planning.");
    expect(screen.getByLabelText("Recipe name").props.value).toBe("");
    expect(screen.queryByText(warning)).toBeNull();
    expect(screen.queryByText("Finishing touches")).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(screen.saved).toHaveBeenCalledTimes(1);
  } finally { screen.close(); }
});

test("required-field warnings appear only after an invalid save, never from editing or blur", async () => {
  const screen = setup();
  try {
    fireEvent(screen.getByLabelText("Recipe name"), "blur");
    expect(screen.queryByText(warning)).toBeNull();
    fireEvent.press(screen.getByLabelText("Save recipe"));
    expect(screen.getByText(warning)).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText("Recipe name"), recipe.name);
    fireEvent.changeText(screen.getByLabelText("Servings"), "31");
    fireEvent(screen.getByLabelText("Servings"), "blur");
    expect(screen.getByLabelText("Save recipe")).toBeEnabled();
    fireEvent.press(screen.getByLabelText("Save recipe"));
    expect(screen.getByText(warning)).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText("Servings"), "1.5");
    fireEvent.press(screen.getByLabelText("Save recipe"));
    expect(request).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText("Servings"), "1");
    expect(screen.queryByText(warning)).toBeNull();
    expect(screen.getByLabelText("Save recipe")).toBeEnabled();
    expect(request).not.toHaveBeenCalled();
  } finally { screen.close(); }
});

test.each(["", "0", "31", "1.5", "not a number"])("invalid servings %s stay quiet until Save and cannot reach the API", servings => {
  const screen = setup();
  try {
    fireEvent.changeText(screen.getByLabelText("Recipe name"), recipe.name);
    fireEvent.changeText(screen.getByLabelText("Servings"), servings);
    fireEvent(screen.getByLabelText("Servings"), "blur");
    expect(screen.queryByText(warning)).toBeNull();
    fireEvent.press(screen.getByLabelText("Save recipe"));
    expect(screen.getByText(warning)).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByLabelText("Servings"), "4");
    expect(screen.queryByText(warning)).toBeNull();
  } finally { screen.close(); }
});

test("invalid timing retains the existing disabled Save guard", () => {
  const screen = setup();
  try {
    fireEvent.changeText(screen.getByLabelText("Recipe name"), recipe.name);
    fireEvent.changeText(screen.getByLabelText("Prep minutes"), "1.5");
    expect(screen.getByLabelText("Save recipe")).toBeDisabled();
    fireEvent.press(screen.getByLabelText("Save recipe"));
    expect(screen.getByText("Use whole minutes, up to 1440 in total.")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByText(warning)).toBeNull();
  } finally { screen.close(); }
});

test("saved recommendations match Needs Work and Complete anyway records completion without another create", async () => {
  const screen = setup();
  try {
    await saveRecipe(screen);
    for (const suggestion of ["Add ingredients", "Add preparation steps", "Add a recipe photo", "Add prep or cook time"]) {
      expect(screen.getAllByText(suggestion)).toHaveLength(1);
    }
    expect(screen.saved).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Complete anyway"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalledWith(expect.objectContaining({ id: recipe.id, feedback_completed: true })));
    expect(request).toHaveBeenCalledWith("/api/v1/recipes/feedback-preferences", {
      method: "PUT", body: JSON.stringify({ recipe_ids: [recipe.id], action: "complete" })
    });
    expect(request.mock.calls.filter(([path]) => path === "/api/v1/recipes")).toHaveLength(1);
    expect(screen.queryByText("Finishing touches")).toBeNull();
    expect(screen.queryByText(warning)).toBeNull();
    expect(screen.getByLabelText("Recipe name").props.value).toBe("");
  } finally { screen.close(); }
});

test.each(["Keep editing", "Close finishing touches"])("%s retains the form and updates the same saved recipe", async action => {
  const screen = setup();
  try {
    fireEvent.changeText(screen.getByLabelText("Calories"), "120");
    await saveRecipe(screen);
    fireEvent.press(screen.getByLabelText(action));
    expect(screen.queryByText("Finishing touches")).toBeNull();
    expect(screen.getByText("Edit recipe")).toBeTruthy();
    expect(screen.getByLabelText("Recipe name").props.value).toBe(recipe.name);
    expect(screen.getByLabelText("Calories").props.value).toBe("120");
    fireEvent.changeText(screen.getByLabelText("Ingredients"), "1 cup milk");
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await screen.findByText("Finishing touches");
    expect(request).toHaveBeenCalledWith(`/api/v1/recipes/${recipe.id}`, expect.objectContaining({ method: "PUT" }));
    expect(request.mock.calls.filter(([path]) => path === "/api/v1/recipes")).toHaveLength(1);
    expect(screen.saved).not.toHaveBeenCalled();
  } finally { screen.close(); }
});

test("a failed completion can retry without recreating the saved recipe", async () => {
  let completions = 0;
  request.mockImplementation(async path => {
    if (path.endsWith("/feedback-preferences")) {
      if (++completions === 1) throw new Error("Connection unavailable. Try again.");
      return [{ ...recipe, feedback_completed: true }];
    }
    return recipe;
  });
  const screen = setup();
  try {
    await saveRecipe(screen);
    fireEvent.press(screen.getByLabelText("Complete anyway"));
    await screen.findByText("Connection unavailable. Try again.");
    expect(screen.getByText("Recipe saved. These details are optional.")).toBeTruthy();
    expect(screen.saved).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Complete anyway"));
    await waitFor(() => expect(screen.saved).toHaveBeenCalledTimes(1));
    expect(completions).toBe(2);
    expect(request.mock.calls.filter(([path]) => path === "/api/v1/recipes")).toHaveLength(1);
  } finally { screen.close(); }
});

test("an unconfirmed completion never claims success or clears the recipe", async () => {
  request.mockImplementation(async path => path.endsWith("/feedback-preferences") ? [] : recipe);
  const screen = setup();
  try {
    await saveRecipe(screen);
    fireEvent.press(screen.getByLabelText("Complete anyway"));
    await screen.findByText("Recipe saved. Review completion was not confirmed. Try again.");
    expect(screen.saved).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Keep editing"));
    expect(screen.getByLabelText("Recipe name").props.value).toBe(recipe.name);
  } finally { screen.close(); }
});

test("failed creation preserves input and never opens the completion popup", async () => {
  request.mockRejectedValue(new Error("Save failed"));
  const screen = setup();
  try {
    fireEvent.changeText(screen.getByLabelText("Recipe name"), recipe.name);
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await screen.findByText("Save failed");
    expect(screen.queryByText("Finishing touches")).toBeNull();
    expect(screen.getByLabelText("Recipe name").props.value).toBe(recipe.name);
    expect(screen.saved).not.toHaveBeenCalled();
  } finally { screen.close(); }
});

test("finishing touches cannot override a recipe that still requires server validation", async () => {
  request.mockResolvedValue({ ...recipe, validation_status: "requires_review" });
  const screen = setup();
  try {
    fireEvent.changeText(screen.getByLabelText("Recipe name"), recipe.name);
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await screen.findByText("Recipe saved. Review these details before completing.");
    expect(screen.getByLabelText("Complete anyway")).toBeDisabled();
    fireEvent.press(screen.getByLabelText("Complete anyway"));
    expect(request.mock.calls.some(([path]) => path.endsWith("/feedback-preferences"))).toBe(false);
  } finally { screen.close(); }
});

test("rapid save and complete taps each dispatch only one request", async () => {
  let finishSave!: (value: Recipe) => void;
  let finishReview!: (value: Recipe[]) => void;
  const saved = new Promise<Recipe>(resolve => { finishSave = resolve; });
  const reviewed = new Promise<Recipe[]>(resolve => { finishReview = resolve; });
  request.mockImplementation(path => path.endsWith("/feedback-preferences") ? reviewed : saved);
  const screen = setup();
  try {
    fireEvent.changeText(screen.getByLabelText("Recipe name"), recipe.name);
    act(() => {
      fireEvent.press(screen.getByLabelText("Save recipe"));
      fireEvent.press(screen.getByLabelText("Save recipe"));
    });
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    await act(async () => finishSave(recipe));
    await screen.findByLabelText("Complete anyway");
    await waitFor(() => expect(screen.getByLabelText("Complete anyway")).toBeEnabled());
    act(() => {
      fireEvent.press(screen.getByLabelText("Complete anyway"));
      fireEvent.press(screen.getByLabelText("Complete anyway"));
    });
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await act(async () => finishReview([{ ...recipe, feedback_completed: true }]));
    await waitFor(() => expect(screen.saved).toHaveBeenCalledTimes(1));
  } finally { finishSave(recipe); finishReview([{ ...recipe, feedback_completed: true }]); screen.close(); }
});

test("continued AI editing updates the approved recipe instead of approving a second time", async () => {
  const draft: AiRecipeJob = { id: "ai-draft", status: "ready", draft: {
    name: recipe.name, description: "", servings: 4, prep_minutes: null, cook_minutes: null, total_minutes: null,
    difficulty: "easy", meal_type: "beverages", ingredients: [], instructions: [], review_notes: []
  } };
  const screen = setup(draft);
  try {
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await screen.findByLabelText("Keep editing");
    await waitFor(() => expect(screen.getByLabelText("Keep editing")).toBeEnabled());
    fireEvent.press(screen.getByLabelText("Keep editing"));
    fireEvent.press(screen.getByLabelText("Save recipe"));
    await screen.findByText("Finishing touches");
    expect(request.mock.calls.filter(([path]) => path.endsWith("/approve"))).toHaveLength(1);
    expect(request).toHaveBeenCalledWith(`/api/v1/recipes/${recipe.id}`, expect.objectContaining({ method: "PUT" }));
  } finally { screen.close(); }
});

test("finishing suggestions preserve unknown review notes and deduplicate photo recommendations", () => {
  expect(hasRecipeFeedback(recipe)).toBe(true);
  expect(recipeFinishingTouches({ ...recipe, validation_warnings: ["Review ingredient quantity"], duplicate_status: "exact_duplicate", image_status: "rejected" }))
    .toEqual(["Review ingredient quantity", "Review the possible duplicate", "Choose a different recipe photo"]);
  expect(recipeFinishingTouches({ ...recipe, validation_status: "requires_review", validation_warnings: [], image_status: "validated" }))
    .toEqual(["Review the recipe details"]);
  expect(hasRecipeFeedback({ ...recipe, validation_warnings: [], image_status: "validated" })).toBe(false);
});
