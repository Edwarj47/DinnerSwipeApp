import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Linking,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from "react-native";

import { Button } from "@/components/Button";
import { BottomSheetModal } from "@/components/BottomSheetModal";
import { PhotoCredit } from "@/components/PhotoCredit";
import { useTransientMessage } from "@/components/useTransientMessage";
import { shadow, useThemeColors, useThemedStyles, ThemeColors } from "@/components/theme";
import { formatDifficulty, formatMealType, formatSourceType } from "@/features/recipes/recipeDisplay";
import { apiFetch } from "@/services/api";
import { Recipe } from "@/services/types";
import { usePlannerStore } from "@/stores/plannerStore";
import { useMeasurementUnits } from "@/services/measurementPreferences";
import { ingredientWeightNote } from "@/services/weightUnits";
import { canShareRecipes } from "@/features/groups/groupAccess";
import { useSpace } from "@/features/groups/useSpace";
import { RecipeNutritionPanel } from "./RecipeNutritionPanel";
import { RecipePhotoEditor } from "./RecipePhotoEditor";
import { ManualRecipePanel } from "./ManualRecipePanel";

type RecipeAction = "add" | "skip" | "favorite" | "hide";

type Props = {
  recipe: Recipe | null;
  visible: boolean;
  onClose: () => void;
  onAction?: (action: RecipeAction) => void;
  onUpdated?: (recipe: Recipe) => void;
  planningAction?: { label: string; onPress: () => void; busy: boolean; error?: string };
};

export function RecipeDetailSheet({ recipe: originalRecipe, visible, onClose, onAction, onUpdated, planningAction }: Props) {
  const styles = useThemedStyles(createStyles);
  const Colors = useThemeColors();
  const weightUnit = useMeasurementUnits().ingredient_weight;
  const queryClient = useQueryClient();
  const ownPlanning = Boolean(visible && originalRecipe && !onAction && !planningAction);
  const space = useSpace(ownPlanning);
  const [savedRecipe, setSavedRecipe] = useState<{ sourceId: string; recipe: Recipe } | null>(null);
  const recipe = savedRecipe && savedRecipe.sourceId === originalRecipe?.id ? savedRecipe.recipe : originalRecipe;
  const [editing, setEditing] = useState(false);
  const [checkedIngredients, setCheckedIngredients] = useState<Set<number>>(() => new Set());
  const [status, setStatus] = useTransientMessage();
  const current = useRef({ visible, id: originalRecipe?.id });
  current.current = { visible, id: originalRecipe?.id };
  useEffect(() => { setEditing(false); setSavedRecipe(null); }, [originalRecipe?.id, visible]);
  useEffect(() => { setCheckedIngredients(new Set()); }, [originalRecipe?.id, visible]);
  useEffect(() => { if (!visible) setStatus(""); }, [visible, setStatus]);
  function toggleIngredient(index: number) {
    setCheckedIngredients(current => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index); else next.add(index);
      return next;
    });
  }
  function applyUpdated(updated: Recipe) {
    if (!current.current.visible || current.current.id !== originalRecipe?.id) return false;
    if (originalRecipe) setSavedRecipe({ sourceId: originalRecipe.id, recipe: updated });
    onUpdated?.(updated);
    return true;
  }
  const { sessionId, addSwipe, removeChoice } = usePlannerStore();
  const dragToClose = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          gesture.dy > 12 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy > 72 || gesture.vy > 0.75) {
            onClose();
          }
        }
      }),
    [onClose]
  );
  const actionMutation = useMutation({
    mutationFn: async (payload: { recipe_id: string; action: "add" | "favorite" | "hide"; request_id?: string; groupId?: string; proposing?: boolean; share?: boolean }) => {
      if (payload.action === "add" && payload.groupId) {
        if (payload.share) await apiFetch(`/api/v1/households/${payload.groupId}/recipes`, {
          method: "POST", body: JSON.stringify({ recipe_id: payload.recipe_id })
        });
        return apiFetch(`/api/v1/households/${payload.groupId}/${payload.proposing ? "proposals" : "weekly-plans/current/slots"}`, {
          method: "POST", body: JSON.stringify({ recipe_id: payload.recipe_id })
        });
      }
      return apiFetch("/api/v1/recipes/swipes", { method: "POST", body: JSON.stringify({ recipe_id: payload.recipe_id, action: payload.action, request_id: payload.request_id, session_id: sessionId }) });
    },
    onSuccess: async (_result, variables) => {
      if (current.current.visible && current.current.id === variables.recipe_id) {
        setStatus(variables.action === "add" ? variables.groupId ? variables.proposing ? "Recipe proposed to the group." : "Added to the group week." : "Added to This Week." : variables.action === "favorite" ? "Saved to favorites." : "Recipe hidden.");
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["weekly-plan"] }),
        queryClient.invalidateQueries({ queryKey: ["recipes"] }),
        queryClient.invalidateQueries({ queryKey: ["grocery"] }),
        queryClient.invalidateQueries({ queryKey: ["group-proposals"] }),
        queryClient.invalidateQueries({ queryKey: ["group-library"] }),
        queryClient.invalidateQueries({ queryKey: ["group-recipe-options"] })
      ]);
      if (variables.action === "hide" && current.current.visible && current.current.id === variables.recipe_id) {
        onClose();
      }
    },
    onMutate: () => setStatus(""),
    onError: (_error, payload) => { setStatus(""); if (payload.request_id) removeChoice(payload.request_id); }
  });

  if (!recipe) return null;

  function doAction(kind: RecipeAction) {
    if (!recipe) return;
    if (onAction) {
      onAction(kind);
      return;
    }
    if (kind === "skip") {
      onClose();
      return;
    }
    if (actionMutation.isPending) return;
    if (kind === "add") {
      if (!space.group?.id || space.isError) return;
      if (space.groupId) {
        actionMutation.mutate({ recipe_id: recipe.id, action: kind, groupId: space.groupId, proposing: !space.canManage });
        return;
      }
    }
    const requestId = addSwipe({ recipe, action: kind });
    actionMutation.mutate({ recipe_id: recipe.id, action: kind, request_id: requestId });
  }

  return (
    <BottomSheetModal visible={visible} sheetStyle={styles.sheet} backdropColor="rgba(0,0,0,0.32)" onRequestClose={onClose}>
          <View
            {...dragToClose.panHandlers}
            accessibilityRole="button"
            accessibilityLabel="Drag down to close recipe details"
            style={styles.dragHandle}
          >
            <View style={styles.grabber} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close recipe details" onPress={onClose} style={styles.close}>
            <Ionicons name="close" size={24} color={Colors.ink} />
          </Pressable>
          {status ? <Text accessibilityLiveRegion="polite" style={[styles.status, styles.notice]}>{status}</Text> : null}
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {editing ? <>
              <ManualRecipePanel key={recipe.id} initialRecipe={recipe} onCancel={() => setEditing(false)} onSaved={updated => {
                if (applyUpdated(updated)) { setEditing(false); setStatus(recipe.can_edit ? "Recipe updated." : "Recipe copy saved."); }
              }} />
            </> : <>
            <RecipePhotoEditor key={`photo-${recipe.id}`} recipe={recipe} onUpdated={applyUpdated} />
            <PhotoCredit key={`photo-credit-${recipe.id}`} credit={recipe.photo_credit} />
            <View style={styles.titleRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.kicker}>{formatMealType(recipe.meal_type)} • {formatSourceType(recipe.source_type)}</Text>
                <Text style={styles.title}>{recipe.name}</Text>
              </View>
              {recipe.is_favorite ? (
                <View style={styles.favoriteBadge}>
                  <Ionicons name="heart" size={14} color="#fff" />
                  <Text style={styles.favoriteText}>Saved</Text>
                </View>
              ) : null}
            </View>
            <Button label={recipe.can_edit ? "Edit recipe" : "Customize recipe"} icon="create-outline" onPress={() => { setStatus(""); setEditing(true); }} />
            {recipe.description ? <Text style={styles.description}>{recipe.description}</Text> : null}
            <View style={styles.stats}>
              {recipe.total_minutes != null ? <Stat label="Total" value={`${recipe.total_minutes} min`} /> : null}
              {recipe.prep_minutes != null ? <Stat label="Prep" value={`${recipe.prep_minutes} min`} /> : null}
              <Stat label="Serves" value={String(recipe.servings)} />
              <Stat label="Level" value={formatDifficulty(recipe.difficulty)} />
            </View>
            <RecipeNutritionPanel key={`nutrition-${recipe.id}`} recipe={recipe} onUpdated={applyUpdated} />
            {!recipe.is_archived && !recipe.is_hidden ? <><View style={styles.actionPanel}>
              <Text style={styles.actionTitle}>Choose</Text>
              <View style={styles.actionGrid}>
                <ActionTile
                  title={planningAction?.label ?? (ownPlanning && space.groupId ? space.canManage ? "Plan for group" : "Propose recipe" : "Plan it")}
                  subtitle={planningAction ? "for this group" : ownPlanning && space.groupId ? space.group?.name ?? "for this group" : "add to this week"}
                  icon="add-circle"
                  tone="primary"
                  onPress={() => planningAction ? planningAction.onPress() : doAction("add")}
                  disabled={actionMutation.isPending || planningAction?.busy || (ownPlanning && (!space.group?.id || space.isError))}
                />
                {onAction ? (
                  <ActionTile
                    title="Skip"
                    subtitle="not this session"
                    icon="close-circle"
                    onPress={() => doAction("skip")}
                  />
                ) : null}
                <ActionTile
                  title="Favorite"
                  subtitle="save for later"
                  icon="heart"
                  tone="soft"
                  onPress={() => doAction("favorite")}
                  disabled={actionMutation.isPending}
                />
                <ActionTile
                  title="Never show"
                  subtitle="hide suggestion"
                  icon="eye-off"
                  tone="danger"
                  onPress={() => doAction("hide")}
                  disabled={actionMutation.isPending}
                />
              </View>
              {ownPlanning && space.isError ? <Text accessibilityRole="alert" style={styles.error}>Couldn't load your planning group. Try again.</Text> : null}
              {ownPlanning && space.isError ? <Button label="Retry planning group" icon="refresh" onPress={() => { void space.refetch(); }} /> : null}
              {actionMutation.isPending ? <Text accessibilityLiveRegion="polite" style={styles.status}>Saving choice...</Text> : null}
              {actionMutation.error && actionMutation.variables?.recipe_id === recipe.id ? <Text accessibilityRole="alert" style={styles.error}>{actionMutation.error instanceof Error ? actionMutation.error.message : "Unable to save choice."}</Text> : null}
              {ownPlanning && recipe.can_edit && space.groupId && space.group && canShareRecipes(space.group) && actionMutation.variables?.groupId === space.groupId &&
                actionMutation.variables.recipe_id === recipe.id && actionMutation.isError && (actionMutation.error as { status?: number }).status === 404 ? <>
                  <Text style={styles.description}>Share this recipe with {space.group?.name} before planning it there.</Text>
                  <Button label={space.canManage ? "Share and plan" : "Share and propose"} icon="share-social-outline"
                    onPress={() => actionMutation.mutate({ recipe_id: recipe.id, action: "add", groupId: space.groupId, proposing: !space.canManage, share: true })} />
                </> : null}
            </View>
            {planningAction?.error ? <Text accessibilityRole="alert" style={styles.error}>{planningAction.error}</Text> : null}</> : null}
            <RecipeSection title="Ingredients">
              {recipe.ingredients.map((item, index) => {
                const equivalent = ingredientWeightNote(item.quantity, item.unit, weightUnit);
                const checked = checkedIngredients.has(index);
                const section = item.section?.trim();
                return (
                <Fragment key={`${item.original_text}-${index}`}>
                {section && section !== recipe.ingredients[index - 1]?.section?.trim() ? (
                  <Text accessibilityRole="header" style={styles.componentHeading}>{section}</Text>
                ) : null}
                <Pressable style={styles.ingredientRow}
                  accessibilityRole="checkbox" accessibilityLabel={item.original_text} accessibilityState={{ checked }} aria-checked={checked}
                  onPress={() => toggleIngredient(index)}
                  {...(Platform.OS === "web" ? { onKeyDown: (event: { key?: string; repeat?: boolean; nativeEvent?: { key?: string; repeat?: boolean }; preventDefault: () => void }) => {
                    if ((event.key ?? event.nativeEvent?.key) === " ") {
                      event.preventDefault();
                      if (!(event.repeat ?? event.nativeEvent?.repeat)) toggleIngredient(index);
                    }
                  } } : {})}>
                  <View style={[styles.check, checked && styles.checked]}>
                    {checked ? <Ionicons name="checkmark" size={16} color="#fff" /> : null}
                  </View>
                  <View style={{ flex: 1, gap: 4 }}><Text style={[styles.rowText, { flex: 0 }, checked && styles.checkedText]}>{item.original_text}</Text>
                    {equivalent ? <Text style={styles.ingredientEquivalent}>{equivalent}</Text> : null}</View>
                </Pressable>
                </Fragment>
                );
              })}
            </RecipeSection>
            <RecipeSection title="Steps">
              {recipe.instructions.map((step, index) => (
                <Fragment key={`${step.step_number}-${step.text}`}>
                {step.section?.trim() && step.section.trim() !== recipe.instructions[index - 1]?.section?.trim() ? (
                  <Text accessibilityRole="header" style={styles.componentHeading}>{step.section.trim()}</Text>
                ) : null}
                <View style={styles.stepRow}>
                  <View style={styles.stepBadge} testID="recipe-step-badge">
                    <Text style={styles.stepNumber}>{step.step_number}</Text>
                  </View>
                  <Text style={styles.rowText}>{step.text}</Text>
                </View>
                </Fragment>
              ))}
            </RecipeSection>
            {recipe.tags.length ? (
              <View style={styles.tags}>
                {recipe.tags.map((tag) => <Text key={tag} style={styles.tag}>{tag}</Text>)}
              </View>
            ) : null}
            {recipe.source_url ? (
              <Pressable accessibilityRole="link" onPress={() => Linking.openURL(recipe.source_url!)} style={styles.sourceLink}>
                <Ionicons name="open-outline" size={18} color={Colors.blue} />
                <Text style={styles.sourceText}>Open original recipe</Text>
              </Pressable>
            ) : null}
            </>}
          </ScrollView>
    </BottomSheetModal>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.stat}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.statValue}>
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function ActionTile({
  title,
  subtitle,
  icon,
  tone = "default",
  disabled = false,
  onPress
}: {
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone?: "default" | "primary" | "soft" | "danger";
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const Colors = useThemeColors();
  const isPrimary = tone === "primary" || tone === "danger";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.actionTile,
        tone === "primary" ? styles.actionTilePrimary : null,
        tone === "soft" ? styles.actionTileSoft : null,
        tone === "danger" ? styles.actionTileDanger : null,
        disabled ? { opacity: 0.45 } : null
      ]}
    >
      <Ionicons name={icon} size={19} color={isPrimary ? "#fff" : Colors.ink} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.actionTileTitle, isPrimary ? styles.actionTileTitleLight : null]}>
          {title}
        </Text>
        <Text style={[styles.actionTileSubtitle, isPrimary ? styles.actionTileSubtitleLight : null]}>
          {subtitle}
        </Text>
      </View>
    </Pressable>
  );
}

function RecipeSection({ title, children }: { title: string; children: ReactNode }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

const createStyles = (Colors: ThemeColors) => (StyleSheet.create({
  sheet: { width: "100%", maxWidth: 960, alignSelf: "center", maxHeight: "92%", backgroundColor: Colors.background, borderTopLeftRadius: 18, borderTopRightRadius: 18, overflow: "hidden", ...shadow },
  dragHandle: { minHeight: 28, alignItems: "center", justifyContent: "center" },
  grabber: { width: 42, height: 5, borderRadius: 999, backgroundColor: Colors.border },
  close: { position: "absolute", top: 14, right: 14, zIndex: 2, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.9)", alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 30, gap: 16 },
  titleRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  kicker: { color: Colors.basil, fontWeight: "900", textTransform: "uppercase", fontSize: 12 },
  title: { color: Colors.ink, fontSize: 28, lineHeight: 33, fontWeight: "900" },
  description: { color: Colors.muted, fontSize: 15, lineHeight: 22 },
  favoriteBadge: { flexDirection: "row", gap: 5, alignItems: "center", backgroundColor: Colors.accent, borderRadius: 999, paddingHorizontal: 10, minHeight: 30 },
  favoriteText: { color: "#fff", fontWeight: "900", fontSize: 12 },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  stat: { width: "48%", minHeight: 64, backgroundColor: Colors.surface, borderColor: Colors.border, borderWidth: 1, borderRadius: 8, padding: 10, justifyContent: "center" },
  statValue: { color: Colors.ink, fontWeight: "900", fontSize: 17, textTransform: "capitalize" },
  statLabel: { color: Colors.muted, fontWeight: "800", fontSize: 11, textTransform: "uppercase", marginTop: 2 },
  actionPanel: { borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: 16, gap: 8 },
  actionTitle: { color: Colors.ink, fontWeight: "900", textTransform: "uppercase", fontSize: 12 },
  actionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  actionTile: { width: "48%", minHeight: 62, flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: Colors.border, borderRadius: 8, backgroundColor: Colors.surface, paddingHorizontal: 11, paddingVertical: 9 },
  actionTilePrimary: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  actionTileSoft: { backgroundColor: Colors.accentSoft, borderColor: "#f0c7c4" },
  actionTileDanger: { backgroundColor: Colors.danger, borderColor: Colors.danger },
  actionTileTitle: { color: Colors.ink, fontWeight: "900", fontSize: 15 },
  actionTileTitleLight: { color: "#fff" },
  actionTileSubtitle: { color: Colors.muted, marginTop: 1, fontSize: 12 },
  actionTileSubtitleLight: { color: "rgba(255,255,255,0.82)" },
  votePanel: { backgroundColor: Colors.accentSoft, borderRadius: 8, padding: 12, gap: 10 },
  voteActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  section: { borderTopColor: Colors.border, borderTopWidth: 1, paddingTop: 16, gap: 8 },
  sectionTitle: { color: Colors.ink, fontWeight: "900", fontSize: 18 },
  componentHeading: { color: Colors.basil, fontWeight: "800", fontSize: 14, paddingTop: 8 },
  ingredientRow: { flexDirection: "row", gap: 10, alignItems: "center", minHeight: 44, paddingVertical: 6 },
  check: { width: 22, height: 22, flexShrink: 0, borderRadius: 6, borderColor: Colors.border, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  checked: { backgroundColor: Colors.basil, borderColor: Colors.basil },
  checkedText: { textDecorationLine: "line-through", color: Colors.muted },
  stepRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  stepBadge: { minWidth: 32, minHeight: 32, borderRadius: 8, backgroundColor: Colors.accentSoft, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, paddingVertical: 4, flexShrink: 0 },
  stepNumber: { color: Colors.accent, fontWeight: "900", fontSize: 14, textAlign: "center", includeFontPadding: false },
  rowText: { color: Colors.ink, fontSize: 16, lineHeight: 23, flex: 1 },
  ingredientEquivalent: { color: Colors.muted, fontSize: 14, lineHeight: 20 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tag: { backgroundColor: Colors.surface, borderColor: Colors.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, color: Colors.muted, fontWeight: "800" },
  sourceLink: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 44 },
  sourceText: { color: Colors.blue, fontWeight: "900" },
  status: { color: Colors.basil, fontWeight: "700" },
  notice: { paddingHorizontal: 16, paddingRight: 64, paddingBottom: 8 },
  error: { color: Colors.danger }
}));
