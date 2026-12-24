import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { BottomSheetModal } from "@/components/BottomSheetModal";
import { Button } from "@/components/Button";
import { SearchField } from "@/components/SearchField";
import { useThemeColors } from "@/components/theme";

export function TagFilter({ options, value, onChange }: {
  options: string[]; value: string[]; onChange: (tags: string[]) => void;
}) {
  const colors = useThemeColors();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [term, setTerm] = useState("");
  const matching = options.filter(tag => tag.includes(term.trim().toLowerCase()));
  return <>
    <Button label="" icon={value.length ? "pricetags" : "pricetags-outline"} variant={value.length ? "primary" : "quiet"}
      accessibilityLabel="Filter by tag" onPress={() => { setDraft(value); setTerm(""); setOpen(true); }} />
    <BottomSheetModal visible={open} onRequestClose={() => setOpen(false)} sheetStyle={[styles.sheet, { backgroundColor: colors.surface }]}>
      <View style={styles.row}>
        <Text style={[styles.heading, { color: colors.ink }]}>Match any tag</Text>
        <Button label="" icon="close" variant="quiet" accessibilityLabel="Close tag filter" onPress={() => setOpen(false)} />
      </View>
      {options.length > 8 ? <SearchField accessibilityLabel="Search tags" placeholder="Search tags" value={term} onChangeText={setTerm} showSearchIcon /> : null}
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }}>
        {matching.map(tag => {
          const checked = draft.includes(tag);
          return <Pressable key={tag} accessibilityRole="checkbox" accessibilityLabel={tag} accessibilityState={{ checked }}
            style={styles.row} onPress={() => setDraft(checked ? draft.filter(item => item !== tag) : [...draft, tag])}>
            <Ionicons name={checked ? "checkbox" : "square-outline"} size={22} color={checked ? colors.accent : colors.muted} />
            <Text style={{ color: colors.ink, fontSize: 16, flex: 1 }}>{tag}</Text>
          </Pressable>;
        })}
        {!matching.length ? <Text style={{ color: colors.muted }}>No matching tags</Text> : null}
      </ScrollView>
      <View style={styles.row}>
        <Button label="Clear" variant="quiet" onPress={() => setDraft([])} />
        <View style={{ flex: 1 }}><Button label={draft.length ? "Apply (" + draft.length + ")" : "All recipes"} icon="checkmark" variant="primary"
          onPress={() => { onChange(draft); setOpen(false); }} /></View>
      </View>
    </BottomSheetModal>
  </>;
}

const styles = StyleSheet.create({
  sheet: { width: "100%", maxWidth: 520, maxHeight: "80%", padding: 16, gap: 10, borderRadius: 8 },
  row: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 10 },
  heading: { flex: 1, fontWeight: "800", fontSize: 20 }
});
