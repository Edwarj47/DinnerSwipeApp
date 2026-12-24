import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { Linking, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";

import { ChoiceField } from "@/components/ChoiceField";
import { categories, GroceryView, Organization, retailers, shoppingSections } from "@/features/grocery/organization";
import { Button } from "@/components/Button";
import { useTransientMessage } from "@/components/useTransientMessage";
import { Screen } from "@/components/Screen";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useThemeColors, useThemedStyles, ThemeColors } from "@/components/theme";
import { apiFetch as remoteFetch } from "@/services/api";
import { useOfflineStatus } from "@/services/offlineStore";
import { useSpace } from "@/features/groups/useSpace";
import { SpaceSelector } from "@/features/groups/SpaceSelector";
import { TourTarget } from "@/features/onboarding/TourTarget";
import { PantryCoverageEditor, PantrySelection } from "@/features/grocery/PantryCoverageEditor";
import { convertWeight, formatWeight, weightFactor, WeightUnit } from "@/services/weightUnits";
import { useMeasurementUnits } from "@/services/measurementPreferences";

type GroceryItem = {
  id: string;
  normalized_name?: string;
  display_name: string;
  quantity: number | null;
  required_quantity?: number | null;
  unit: string | null;
  category: string;
  is_checked: boolean;
  walmart_search_url?: string;
  retailer_display_name?: string;
  retailer_search_url?: string;
  match_status: string;
  notes?: string | null;
  recipe_quantity?: number | null;
  recipe_count?: number;
};
type PantryItem = { id: string; normalized_name: string; category: string; coverage_mode?: string; quantity?: number | null; unit?: string | null; week_start?: string | null; needs_confirmation?: boolean };
type RecipeGroup = { recipe_id: string | null; recipe_name: string; items: GroceryItem[] };
type GroceryListResponse = Organization & { items: GroceryItem[]; recipe_groups?: RecipeGroup[]; retailer_display_name?: string; pantry_coverage_version?: number };
type GroceryMode = "list" | "add" | "pantry";
type GroceryPatch = { sequence: number; item: GroceryItem; patch: Partial<GroceryItem> };

export default function GroceryScreen() {
  const space = useSpace();
  const styles = useThemedStyles(createStyles);
  const client = useQueryClient();
  useEffect(() => {
    if (space.groupId && space.groceryAccess === "none") {
      for (const key of ["grocery", "pantry"]) client.removeQueries({ queryKey: [key, space.groupId] });
    }
  }, [space.groupId, space.groceryAccess, client]);
  if (space.groupId && space.groceryAccess === "none" && !space.isError) {
    return <Screen contentWidth={960} header={<Text style={styles.title}>Grocery List</Text>}>
      <SpaceSelector label="Shopping for" />
      <Text style={styles.empty}>Grocery access is off for your role in this group.</Text>
    </Screen>;
  }
  return <GroceryContent key={space.key + ":" + space.groceryAccess} />;
}

function GroceryContent() {
  const styles = useThemedStyles(createStyles);
  const Colors = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 370;
  const space = useSpace();
  const apiFetch = <T,>(path: string, init?: RequestInit) => init ? remoteFetch<T>(space.path(path), init) : remoteFetch<T>(space.path(path));
  const weightUnit = useMeasurementUnits().ingredient_weight;
  const queryClient = useQueryClient();
  const [status, setStatus] = useTransientMessage();
  const [viewOverride, setView] = useState<GroceryView>();
  const [settings, setSettings] = useState(false);
  const [manualCategory, setManualCategory] = useState("household");
  const [mode, setMode] = useState<GroceryMode>("list");
  const params = useLocalSearchParams<{ mode?: string; tour?: string }>();
  useEffect(() => {
    if (params.mode === "list" || params.mode === "add" || params.mode === "pantry") setMode(params.mode);
  }, [params.mode, params.tour]);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [manualName, setManualName] = useState("");
  const [manualQty, setManualQty] = useState("");
  const [manualUnit, setManualUnit] = useState("");
  const [pantryName, setPantryName] = useState("");
  const [pantrySelection, setPantrySelection] = useState<PantrySelection | null>(null);
  const [pendingPatches, setPendingPatches] = useState<GroceryPatch[]>([]);
  const pendingRef = useRef(pendingPatches);
  const sequence = useRef(0);
  const queuedEdits = useOfflineStatus(state => state.edits);
  const canEdit = !space.groupId || space.groceryAccess === "edit";
  const groceryKey = space.queryKey("grocery");
  const { data, error: loadError } = useQuery<GroceryListResponse>({ queryKey: groceryKey, queryFn: ({ signal }) => apiFetch<GroceryListResponse>("/api/v1/grocery-lists/current", { signal }), enabled: !space.isLoading && !space.isError, refetchInterval: space.groupId ? 30_000 : false });
  const { data: pantry } = useQuery<PantryItem[]>({ queryKey: space.queryKey("pantry"), queryFn: () => apiFetch<PantryItem[]>("/api/v1/grocery-lists/pantry"), enabled: !space.isLoading && !space.isError, refetchInterval: space.groupId ? 30_000 : false });
  const list = useMemo<GroceryListResponse | undefined>(() => {
    const current = data as GroceryListResponse | undefined;
    if (!current) return undefined;
    const changes = new Map<string, Partial<GroceryItem>>();
    for (const edit of queuedEdits) if (edit.kind === "grocery_update" && edit.household_id === space.groupId && edit.target_id) {
      changes.set(edit.target_id, { ...changes.get(edit.target_id), ...edit.values });
    }
    for (const { item, patch } of pendingPatches) changes.set(item.id, { ...changes.get(item.id), ...patch });
    return { ...current, items: current.items.map(item => changes.has(item.id) ? { ...item, ...changes.get(item.id) } : item) };
  }, [data, queuedEdits, pendingPatches, space.groupId]);
  const pantryReady = list?.pantry_coverage_version === 1;
  const view = viewOverride ?? list?.view ?? "category";
  const organize = useMutation({
    scope: { id: "grocery-organization" },
    mutationFn: (changes: Organization & { item?: string; category?: string | null }) =>
      remoteFetch("/api/v1/grocery-lists/preferences", { method: "PATCH", body: JSON.stringify(changes) }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["grocery"] }); },
    onError: () => setView(undefined)
  });
  const grouped = useMemo<RecipeGroup[]>(() => {
    if (!list) return [];
    if (view !== "recipe") return shoppingSections(list.items, view, list.retailer_display_name);
    if (!list.recipe_groups) return list.items.length ? [{ recipe_id: null, recipe_name: "Shopping items", items: list.items }] : [];
    const shopping = new Map(list.items.map(item => [item.id, item]));
    // The canonical rows also contain queued offline edits shared by all recipe groups.
    return list.recipe_groups.map(group => ({ ...group, items: group.items.filter(item => shopping.has(item.id)).map(item => ({ ...item, ...shopping.get(item.id) })) }));
  }, [list, view]);
  const refreshPantry = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["pantry"] }),
      queryClient.invalidateQueries({ queryKey: ["grocery"] })
    ]);
  };
  const itemsLeft = list?.items.filter((item: GroceryItem) => !item.is_checked && item.quantity !== 0).length ?? 0;
  const regen = useMutation({
    mutationFn: () => apiFetch("/api/v1/grocery-lists/current/regenerate", { method: "POST" }),
    onSuccess: async () => {
      setStatus("List regenerated from this week.");
      setMode("list");
      await queryClient.invalidateQueries({ queryKey: ["grocery"] });
    }
  });
  const patchItem = useMutation({
    networkMode: "always",
    scope: { id: `grocery-update:${space.key}` },
    mutationFn: ({ item, patch }: GroceryPatch) =>
      apiFetch<{ status?: string }>(`/api/v1/grocery-lists/items/${item.id}`, { method: "PATCH", body: JSON.stringify(patch) }),
    onMutate: () => {
      const query = queryClient.getQueryCache().find({ queryKey: groceryKey, exact: true });
      void queryClient.cancelQueries({ queryKey: groceryKey, exact: true });
      return query;
    },
    onSuccess: async (result, { item, patch }, query) => {
      // Do not recreate a cleared account cache or let an older poll undo this save.
      if (!query || queryClient.getQueryCache().find({ queryKey: groceryKey, exact: true }) !== query) return;
      await queryClient.cancelQueries({ queryKey: groceryKey, exact: true });
      if (queryClient.getQueryCache().find({ queryKey: groceryKey, exact: true }) !== query) return;
      queryClient.setQueryData<GroceryListResponse>(groceryKey, (previous: GroceryListResponse | undefined) => previous ? {
        ...previous, items: previous.items.map(row => row.id === item.id ? { ...row, ...patch } : row)
      } : previous);
      if (result?.status !== "saved_on_device") void queryClient.invalidateQueries({ queryKey: groceryKey, exact: true });
    },
    onSettled: (_result, _error, change) => {
      pendingRef.current = pendingRef.current.filter(pending => pending.sequence !== change.sequence);
      setPendingPatches(pendingRef.current);
    }
  });
  const updateItem = (item: GroceryItem, patch: Partial<GroceryItem>) => {
    const change = { sequence: ++sequence.current, item, patch };
    pendingRef.current = [...pendingRef.current, change];
    setPendingPatches(pendingRef.current);
    patchItem.mutate(change);
  };
  const toggleItem = (item: GroceryItem) => {
    let checked = queryClient.getQueryData<GroceryListResponse>(groceryKey)?.items.find(row => row.id === item.id)?.is_checked ?? item.is_checked;
    for (const edit of useOfflineStatus.getState().edits) if (edit.kind === "grocery_update" && edit.household_id === space.groupId && edit.target_id === item.id && typeof edit.values.is_checked === "boolean") checked = edit.values.is_checked;
    for (const change of pendingRef.current) if (change.item.id === item.id && change.patch.is_checked !== undefined) checked = change.patch.is_checked;
    updateItem(item, { is_checked: !checked });
  };
  const deleteItem = useMutation({
    mutationFn: (item: GroceryItem) => apiFetch(`/api/v1/grocery-lists/items/${item.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      setStatus("Item removed.");
      await queryClient.invalidateQueries({ queryKey: ["grocery"] });
    }
  });
  const addManual = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/grocery-lists/current/items", {
        method: "POST",
        body: JSON.stringify({
          display_name: manualName.trim(),
          quantity: manualQty ? Number(manualQty) : null,
          unit: manualUnit.trim() || null,
          category: manualCategory
        })
      }),
    onSuccess: async () => {
      setManualName("");
      setManualQty("");
      setManualUnit("");
      setManualCategory("household");
      setStatus("Item added.");
      setMode("list");
      await queryClient.invalidateQueries({ queryKey: ["grocery"] });
    }
  });
  const deletePantry = useMutation({
    mutationFn: (item: PantryItem) => apiFetch(`/api/v1/grocery-lists/pantry/${item.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      setStatus("Removed from pantry. Shopping list updated.");
      await refreshPantry();
    }
  });
  const error = [loadError, organize.error, regen.error, patchItem.error, deleteItem.error, addManual.error, deletePantry.error].find(Boolean);
  if (space.isLoading || space.isError) return <Screen contentWidth={960} header={<Text style={styles.title}>Grocery List</Text>}><Text style={styles.subtitle}>{space.isError ? "Couldn't load your kitchen." : "Loading your kitchen..."}</Text>{space.isError ? <Button label="Retry kitchen" icon="refresh" onPress={() => { void space.refetch(); }} /> : null}</Screen>;
  return (
    <Screen contentWidth={960} header={
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Grocery List</Text>
          <Text style={styles.subtitle}>{itemsLeft} left to grab{canEdit ? "" : " · View only"}</Text>
        </View>
        {canEdit && mode !== "pantry" ? <Button label="" icon={mode === "add" ? "close" : "add"} variant="primary" accessibilityLabel={mode === "add" ? "Close item form" : "Add"} onPress={() => { setSettings(false); setMode(mode === "add" ? "list" : "add"); }} /> : null}
        {canEdit ? <Button label="" accessibilityLabel="Regenerate groceries" icon="sync" onPress={() => regen.mutate()} /> : null}
      </View>}>
      <SpaceSelector label="Shopping for" />
      {status ? <Text style={styles.status}>{status}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={{ color: Colors.danger, marginBottom: 10 }}>{error.message}</Text> : null}
      <TourTarget id="grocery-list"><SegmentedControl
        accessibilityLabel="Grocery sections"
        value={mode === "add" ? "list" : mode}
        onChange={setMode}
        options={[
          { label: "List", value: "list" },
          { label: "Pantry", value: "pantry" }
        ]}
      /></TourTarget>
      {canEdit && mode === "add" ? (
      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Add item</Text>
        <View style={styles.nameField}>
          <Text style={styles.fieldLabel}>Item name</Text>
          <TextInput accessibilityLabel="Manual item name" value={manualName} onChangeText={setManualName} maxLength={180}
            placeholder="e.g. Paper towels" placeholderTextColor={Colors.muted} style={[styles.input, styles.formInput]} />
        </View>
        <View style={styles.fieldsRow}>
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Quantity (optional)</Text>
            <TextInput accessibilityLabel="Manual item quantity" value={manualQty} onChangeText={setManualQty} keyboardType="decimal-pad"
              placeholder="e.g. 2" placeholderTextColor={Colors.muted} style={[styles.input, styles.formInput]} />
          </View>
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Unit (optional)</Text>
            <TextInput accessibilityLabel="Manual item unit" value={manualUnit} onChangeText={setManualUnit}
              placeholder="e.g. rolls" placeholderTextColor={Colors.muted} style={[styles.input, styles.formInput]} />
          </View>
        </View>
        <ChoiceField label="Category" options={categories} value={manualCategory} onChange={setManualCategory} />
        <Button label={addManual.isPending ? "Adding..." : "Add"} accessibilityLabel="Add household item" icon="add" variant="primary"
          disabled={!manualName.trim() || addManual.isPending || (!!manualQty && !(Number(manualQty) > 0 && Number(manualQty) <= 9999))} onPress={() => addManual.mutate()} />
      </View>
      ) : null}
      {mode === "pantry" ? (
      <TourTarget id="grocery-pantry"><View style={styles.panel}>
        <Text style={styles.sectionTitle}>In pantry</Text>
        {canEdit && !pantryReady ? <Text style={styles.meta}>Pantry updates are temporarily unavailable.</Text> : null}
        {canEdit ? <View style={styles.inputRow}>
          <TextInput accessibilityLabel="Pantry item" value={pantryName} onChangeText={setPantryName} placeholder="Salt, olive oil, rice" placeholderTextColor={Colors.muted} style={styles.input} />
          <Button label="Add" icon="add" disabled={!pantryReady || !pantryName.trim()} onPress={() => setPantrySelection({ name: pantryName.trim(), normalizedName: pantryName.trim(), category: "pantry" })} />
        </View> : null}
        <View style={styles.chips}>
          {(pantry ?? []).map((item: PantryItem) => (
            <View key={item.id} style={styles.pantryRow}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Update ${item.normalized_name} pantry`} disabled={!canEdit || !pantryReady} style={{ flex: 1, gap: 3 }} onPress={() => setPantrySelection({ name: item.normalized_name, normalizedName: item.normalized_name, category: item.category, stockQuantity: item.quantity, stockUnit: item.unit })}>
                <Text style={styles.pantryText}>{item.normalized_name}</Text>
                <Text style={styles.meta}>{item.coverage_mode === "quantity" ? `${formatQuantity({ quantity: item.quantity ?? null, unit: item.unit ?? null }, weightUnit)} on hand` : item.needs_confirmation ? "Confirm this week's coverage" : item.coverage_mode === "enough" ? "Enough for this week's meals" : "Confirm stock amount"}</Text>
              </Pressable>
              {canEdit ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${item.normalized_name} from pantry`} disabled={deletePantry.isPending} onPress={() => deletePantry.mutate(item)} style={styles.removePantry}>
                <Ionicons name="trash-outline" size={20} color={Colors.muted} />
              </Pressable> : null}
            </View>
          ))}
        </View>
      </View></TourTarget>
      ) : null}
      {mode !== "pantry" ? <>
        <View style={[styles.itemControls, { alignItems: "center" }]}>
          <View style={{ flex: 1 }}><SegmentedControl<GroceryView> accessibilityLabel="Group groceries by" value={view}
            options={[{ label: "Category", value: "category" }, { label: "Store", value: "store" }, { label: "Recipe", value: "recipe" }]}
            onChange={value => { setView(value); organize.mutate({ view: value }); }} /></View>
          <Button label="" icon="options-outline" accessibilityLabel="Stores by category" onPress={() => setSettings(!settings)} />
        </View>
        {settings ? <View style={styles.panel}>
          <Text style={styles.sectionTitle}>Stores by category</Text>
          {categories.map(({ value, label }) => <ChoiceField key={value} label={label} disabled={organize.isPending}
            options={[{ value: "", label: "Default (" + (data?.retailer_display_name ?? "Walmart") + ")" }, ...retailers]}
            value={data?.stores?.[value] ?? ""} onChange={store => {
              const stores = { ...data?.stores };
              if (store) stores[value] = store; else delete stores[value];
              organize.mutate({ stores });
            }} />)}
          <Button label="Done" icon="checkmark" disabled={organize.isPending} onPress={() => setSettings(false)} />
        </View> : null}
      </> : null}
      {mode !== "pantry" ? grouped.map((group) => {
        const key = group.recipe_id ?? "additional";
        const collapsed = collapsedGroups.has(key);
        return (
        <View key={key} style={styles.group}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${collapsed ? "Expand" : "Collapse"} ${group.recipe_name}`} accessibilityState={{ expanded: !collapsed }} style={styles.groupHeader} onPress={() => setCollapsedGroups(previous => {
            const next = new Set(previous);
            if (next.has(key)) next.delete(key); else next.add(key);
            return next;
          })}>
            <Ionicons name={collapsed ? "chevron-forward" : "chevron-down"} size={20} color={Colors.basil} />
            <Text style={styles.groupName}>{group.recipe_name}</Text>
            <Text style={styles.meta}>{group.items.filter(item => !item.is_checked && item.quantity !== 0).length} left</Text>
          </Pressable>
          {!collapsed ? group.items.map((item) => {
            const isExpanded = expandedItemId === item.id;
            return (
            <View key={item.id} style={[styles.item, isExpanded ? styles.itemExpanded : null]}>
              <View style={styles.itemTop}>
              <Pressable disabled={!canEdit} accessibilityRole="checkbox" accessibilityLabel={item.display_name} aria-checked={item.is_checked} accessibilityState={{ checked: item.is_checked }} onPress={() => toggleItem(item)} style={styles.checkboxTarget}>
                <View style={[styles.checkbox, item.is_checked && styles.checkboxChecked]}>{item.is_checked ? <Ionicons name="checkmark" size={19} color="#fff" /> : null}</View>
              </Pressable>
              <View style={styles.itemBody}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${canEdit ? "Edit" : "View"} ${item.display_name}`} onPress={() => setExpandedItemId(isExpanded ? null : item.id)} style={styles.itemSummary}>
                  <View style={compact ? styles.stackedProduct : styles.productLine}>
                    <Text style={[styles.name, !compact && { flex: 1 }, item.is_checked && styles.checked]}>{item.display_name}</Text>
                    {item.quantity != null ? <Text style={[styles.amount, !compact && { maxWidth: "48%" }]}>{formatQuantity(item, weightUnit)}</Text> : null}
                  </View>
                  {item.recipe_quantity !== undefined ? <Text style={styles.meta}>Recipe: {formatQuantity({ ...item, quantity: item.recipe_quantity }, weightUnit)}</Text> : null}
                  {item.notes ? <Text style={styles.meta}>{item.notes}</Text> : null}
                </Pressable>
                  {retailerUrl(item) ? (
                  <Pressable accessibilityRole="link" accessibilityLabel={`Search ${item.retailer_display_name ?? "Walmart"} for ${item.display_name}`}
                    onPress={() => { void Linking.openURL(retailerUrl(item)!).catch(() => setStatus("Couldn't open the store.")); }}
                    style={styles.storeLink}>
                    <Ionicons name="search" size={16} color={Colors.accent} />
                    <Text style={{ color: Colors.accent, fontWeight: "700" }}>{item.retailer_display_name ?? "Walmart"}</Text>
                    <Ionicons name="open-outline" size={14} color={Colors.accent} />
                  </Pressable>
                  ) : null}
              </View>
              {canEdit ? <Pressable accessibilityRole="button" accessibilityLabel={`Put ${item.display_name} in pantry`} accessibilityState={{ disabled: !pantryReady }} disabled={!pantryReady} style={[styles.pantryAction, !pantryReady && { opacity: 0.45 }]} onPress={() => {
                const stored = (pantry as PantryItem[] | undefined)?.find(row => row.normalized_name === item.normalized_name);
                setPantrySelection({ itemId: item.id, name: item.display_name, normalizedName: item.normalized_name ?? item.display_name, category: item.category, requiredQuantity: item.required_quantity !== undefined ? item.required_quantity : item.quantity, unit: item.unit, stockQuantity: stored?.quantity, stockUnit: stored?.unit });
              }}>
                <Ionicons name="file-tray-outline" color={Colors.basil} size={20} />
                <Text style={styles.pantryActionText}>In Pantry</Text>
              </Pressable> : null}
              </View>
                {isExpanded ? (
                  <>
                  <ChoiceField label="Category" options={[...categories, { label: "Reset to original", value: "" }]} value={item.category} disabled={organize.isPending}
                    onChange={category => organize.mutate({ item: item.normalized_name ?? item.display_name, category: category || null })} />
                  {canEdit ? <><Text style={styles.meta}>Buy total: {formatQuantity(item, weightUnit)}</Text>
                  <View style={styles.itemControls}>
                  <Button label="" icon="remove" accessibilityLabel={`Decrease ${item.display_name} quantity`} disabled={patchItem.isPending || item.quantity === 0} onPress={() => updateItem(item, { quantity: Math.max(0, (item.quantity ?? 1) - quantityStep(item.unit, weightUnit)) })} />
                  <Button label="" icon="add" accessibilityLabel={`Increase ${item.display_name} quantity`} disabled={patchItem.isPending} onPress={() => updateItem(item, { quantity: (item.quantity ?? 0) + quantityStep(item.unit, weightUnit) })} />
                  <Button label="Delete" icon="trash" variant="danger" onPress={() => deleteItem.mutate(item)} />
                  </View></> : null}
                  </>
                ) : null}
            </View>
            );
          }) : null}
        </View>
      ); }) : null}
      {mode === "list" && data && !data.items?.length ? (
        <View style={styles.emptyPanel}>
          <Text style={styles.emptyTitle}>No grocery items yet</Text>
          <Text style={styles.empty}>{canEdit ? "Plan a meal or add an item." : "No items on the group list."}</Text>
          </View>
      ) : null}
      {pantrySelection ? <PantryCoverageEditor householdId={space.groupId} selection={pantrySelection} onClose={() => setPantrySelection(null)} onSaved={coverage => {
        setPantrySelection(null); setPantryName(""); setExpandedItemId(null);
        setStatus(coverage === "enough" ? "Covered for this week's meals." : "Pantry updated. Shopping amounts recalculated.");
      }} /> : null}
    </Screen>
  );
}

function formatQuantity(item: { quantity: number | null; unit: string | null }, target: WeightUnit | null) {
  if (item.quantity === null) return item.unit ? item.unit : "Quantity needs review";
  const converted = target ? convertWeight(item.quantity, item.unit, target) : null;
  if (converted !== null && target) return `${formatWeight(converted, target)} ${target}`;
  return `${Number(item.quantity.toFixed(2))} ${item.unit ?? ""}`.trim();
}

function quantityStep(unit: string | null, target: WeightUnit | null) {
  const factor = weightFactor(unit);
  return factor !== null && target ? weightFactor(target)! / factor : 1;
}

function retailerUrl(item: GroceryItem) {
  return item.retailer_search_url ?? item.walmart_search_url ?? null;
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  storeLink: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44, alignSelf: "flex-start" },
  header: { flexDirection: "row", gap: 8, justifyContent: "space-between", alignItems: "center" },
  title: { fontSize: 28, fontWeight: "900", color: Colors.ink },
  subtitle: { color: Colors.muted },
  status: { color: Colors.basil, fontWeight: "800", marginBottom: 8 },
  panel: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: 8, padding: 12, gap: 10, marginTop: 12, marginBottom: 12 },
  sectionTitle: { color: Colors.ink, fontSize: 18, fontWeight: "900" },
  inputRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  input: { minHeight: 48, flex: 1, minWidth: 130, borderRadius: 8, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 12, backgroundColor: Colors.surface, color: Colors.ink },
  nameField: { gap: 6 },
  fieldsRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "stretch", gap: 8 },
  field: { flex: 1, minWidth: 110, gap: 6, justifyContent: "flex-end" },
  fieldLabel: { color: Colors.ink, fontSize: 13, lineHeight: 18, fontWeight: "700" },
  formInput: { flex: 0, width: "100%", minWidth: 0 },
  chips: { gap: 8 },
  pantryRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 56, borderBottomWidth: 1, borderColor: Colors.border, paddingVertical: 8 },
  removePantry: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  pantryChip: { flexDirection: "row", gap: 7, alignItems: "center", borderRadius: 999, backgroundColor: Colors.accentSoft, paddingHorizontal: 10, minHeight: 34 },
  pantryText: { color: Colors.accentStrong, fontWeight: "800", textTransform: "capitalize" },
  pantryRemove: { color: Colors.accentStrong, fontWeight: "900", fontSize: 16 },
  group: { marginTop: 12, gap: 8 },
  groupHeader: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: Colors.border },
  groupName: { flex: 1, fontSize: 18, fontWeight: "900", color: Colors.ink },
  item: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, borderRadius: 8, padding: 12, gap: 8 },
  itemTop: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  pantryAction: { minHeight: 44, width: 68, alignItems: "center", justifyContent: "center", gap: 3 },
  pantryActionText: { fontSize: 12, fontWeight: "800", color: Colors.basil },
  itemExpanded: { borderColor: Colors.basil },
  stackedProduct: { alignItems: "flex-start", gap: 4 },
  productLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  amount: { color: Colors.accentStrong, fontWeight: "800", backgroundColor: Colors.accentSoft, borderRadius: 6, paddingVertical: 4, paddingHorizontal: 7, maxWidth: "100%" },
  checkboxTarget: { width: 44, minHeight: 44, flexShrink: 0, alignItems: "center", justifyContent: "center" },
  checkbox: { width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: Colors.border, alignItems: "center", justifyContent: "center" },
  checkboxChecked: { backgroundColor: Colors.basil, borderColor: Colors.basil },
  itemBody: { flex: 1, minWidth: 0, gap: 1 },
  itemSummary: { minHeight: 44, gap: 1 },
  name: { fontSize: 17, fontWeight: "800", color: Colors.ink },
  checked: { textDecorationLine: "line-through", color: Colors.muted },
  meta: { color: Colors.muted, marginTop: 2 },
  itemControls: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  emptyPanel: { alignItems: "center", paddingVertical: 24, gap: 8 },
  emptyTitle: { color: Colors.ink, fontWeight: "900", fontSize: 20 },
  empty: { color: Colors.muted, textAlign: "center" }
});
