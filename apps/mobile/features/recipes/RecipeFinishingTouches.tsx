import { Ionicons } from "@expo/vector-icons";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button } from "@/components/Button";
import { ThemeColors, useThemeColors, useThemedStyles } from "@/components/theme";
import { Recipe } from "@/services/types";
import { recipeFinishingTouches } from "./recipeFeedback";

export function RecipeFinishingTouches({ recipe, busy, error, onEdit, onComplete }: {
  recipe: Recipe;
  busy: boolean;
  error?: string;
  onEdit: () => void;
  onComplete: () => void;
}) {
  const colors = useThemeColors();
  const styles = useThemedStyles(createStyles);
  return <Modal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onEdit(); }}>
    <View style={styles.backdrop}>
      <View style={styles.panel} accessibilityViewIsModal>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>Finishing touches</Text>
          <Button label="" accessibilityLabel="Close finishing touches" icon="close" disabled={busy} onPress={onEdit} />
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.name}>{recipe.name}</Text>
          <Text style={styles.meta}>{recipe.validation_status === "approved" ? "Recipe saved. These details are optional." : "Recipe saved. Review these details before completing."}</Text>
          {recipeFinishingTouches(recipe).map(message => <View key={message} style={styles.suggestion}>
            <Ionicons name="sparkles-outline" size={18} color={colors.basil} />
            <Text style={styles.suggestionText}>{message}</Text>
          </View>)}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        </ScrollView>
        <View style={styles.actions}>
          <Button label={busy ? "Completing..." : "Complete anyway"} icon="checkmark" variant="primary" disabled={busy || recipe.validation_status !== "approved"} onPress={onComplete} />
          <Button label="Keep editing" icon="create-outline" disabled={busy} onPress={onEdit} />
        </View>
      </View>
    </View>
  </Modal>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center", padding: 16 },
  panel: { width: "100%", maxWidth: 520, maxHeight: "85%", backgroundColor: colors.surface, borderRadius: 8, padding: 16, gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, color: colors.ink, fontSize: 22, fontWeight: "800" },
  content: { gap: 12, paddingVertical: 4 },
  name: { color: colors.ink, fontSize: 17, fontWeight: "700" },
  meta: { color: colors.muted, lineHeight: 21 },
  suggestion: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  suggestionText: { flex: 1, color: colors.ink, lineHeight: 21 },
  actions: { gap: 8 },
  error: { color: colors.danger, lineHeight: 21 }
});
