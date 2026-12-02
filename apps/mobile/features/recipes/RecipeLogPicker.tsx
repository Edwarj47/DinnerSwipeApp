import { Ionicons } from "@expo/vector-icons";
import { useInfiniteQuery, useQueries } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/Button";
import { SearchField } from "@/components/SearchField";
import { ThemeColors, useThemeColors, useThemedStyles } from "@/components/theme";
import { Calculation } from "@/features/premium/calculator";
import { NutritionAttribution } from "@/features/premium/NutritionAttribution";
import { apiFetch } from "@/services/api";
import { useOfflineStatus } from "@/services/offlineStore";
import { Recipe } from "@/services/types";
import { RecipePhoto } from "./RecipePhoto";
import { calculatedRecipeCalories, createCalorieLookupQueue } from "./recipePickerNutrition";

const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 1 };

export function RecipeLogPicker({ onSelect }: { onSelect: (recipe: Recipe) => void }) {
  const Colors = useThemeColors();
  const styles = useThemedStyles(createStyles);
  const offline = useOfflineStatus(state => state.offline);
  const [q, setQ] = useState("");
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const [queue] = useState(createCalorieLookupQueue);
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: { item: Recipe; isViewable: boolean }[] }) => {
    setVisibleIds(viewableItems.filter(row => row.isViewable).map(row => row.item.id));
  }, []);
  const recipes = useInfiniteQuery({
    queryKey: ["recipes", "macro-picker", q], initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => apiFetch<Recipe[]>(`/api/v1/recipes?collection=library&limit=30&offset=${pageParam}&q=${encodeURIComponent(q)}`, { signal }),
    getNextPageParam: (last, pages) => last.length === 30 ? pages.length * 30 : undefined
  });
  const rows = recipes.data?.pages.flat() ?? [];
  const calculatedRows = offline ? [] : rows.filter(row => row.calculator_id && visibleIds.includes(row.id));
  const calculations = useQueries({ queries: calculatedRows.map(row => ({
    queryKey: ["nutrition-calculation", row.calculator_id],
    queryFn: ({ signal }: { signal: AbortSignal }) => queue(() => apiFetch<Calculation>(`/api/v1/nutrition/calculations/${row.calculator_id}`, { signal }), signal),
    enabled: !offline, retry: false, staleTime: 60_000, gcTime: 0,
    refetchOnWindowFocus: false, refetchOnReconnect: false
  })) });
  const byId = new Map(calculatedRows.map((row, index) => [row.id, calculations[index]]));
  function calorieLabel(recipe: Recipe) {
    if (!recipe.calculator_id) return recipe.nutrition?.calories != null ? `${recipe.nutrition.calories} cal / serving` : "Calories not entered";
    if (offline) return "Reconnect to view calories";
    const query = byId.get(recipe.id);
    if (!query) return "Calculated nutrition";
    if (query.isPending) return "Loading calories...";
    const calories = query.isError ? null : calculatedRecipeCalories(query.data);
    return calories == null ? "Calories unavailable" : `${calories} cal / serving`;
  }
  return <View style={styles.picker}>
    <SearchField accessibilityLabel="Search recipes to log" placeholder="Search recipes" value={q} onChangeText={setQ} />
    <FlatList testID="recipe-log-list" data={rows} keyExtractor={item => item.id} style={styles.list}
      keyboardShouldPersistTaps="handled" onViewableItemsChanged={onViewableItemsChanged} viewabilityConfig={VIEWABILITY_CONFIG}
      extraData={[visibleIds, calculations, offline]}
      renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={`Log ${item.name}`} style={styles.recipe} onPress={() => onSelect(item)}>
        <RecipePhoto photoUrl={item.photo_url} accessibilityLabel={`${item.name} photo`} style={styles.photo} />
        <View style={styles.body}><Text style={styles.name}>{item.name}</Text><Text style={styles.meta}>{calorieLabel(item)}</Text></View>
        <Ionicons name="add-circle-outline" size={24} color={Colors.accent} />
      </Pressable>}
      ListEmptyComponent={recipes.isLoading ? <Text style={styles.meta}>Loading recipes...</Text> : recipes.isError ? undefined : <Text style={styles.meta}>No recipes found.</Text>}
      ListFooterComponent={<View style={styles.footer}>
        {recipes.isError ? <Button label="Retry recipes" icon="refresh" onPress={() => { void recipes.refetch(); }} /> : null}
        {recipes.hasNextPage ? <Button label="More recipes" icon="chevron-down" disabled={recipes.isFetchingNextPage} onPress={() => { void recipes.fetchNextPage(); }} /> : null}
      </View>} />
    {!offline && calculations.some(query => query.isError || (query.data && calculatedRecipeCalories(query.data) == null)) ?
      <Button label="Refresh calories" icon="refresh" disabled={calculations.some(query => query.isFetching)} onPress={() => {
        for (const query of calculations) if (query.isError || (query.data && calculatedRecipeCalories(query.data) == null)) void query.refetch();
      }} /> : null}
    {!offline && calculations.some(query => !query.isError && query.data?.temporary_nutrition) ? <NutritionAttribution /> : null}
  </View>;
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  picker: { flexShrink: 1, gap: 12 }, list: { flexGrow: 0, flexShrink: 1 }, footer: { gap: 12 },
  recipe: { flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderColor: Colors.border },
  photo: { width: 48, height: 48, borderRadius: 6 }, body: { flex: 1, minWidth: 0 },
  name: { color: Colors.ink, fontSize: 16, fontWeight: "700" }, meta: { color: Colors.muted }
});
