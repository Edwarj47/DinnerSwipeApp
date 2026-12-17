import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { Button } from "@/components/Button";
import { useThemeColors } from "@/components/theme";
import { apiFetch } from "@/services/api";
import { saveProfilePreferences } from "@/services/profilePreferences";
import { customDifficulties, DEFAULT_DIFFICULTIES } from "@/services/recipeDifficulties";
import { UserProfile } from "@/services/types";

export function RecipeDifficultySettings() {
  const colors = useThemeColors(), client = useQueryClient();
  const [label, setLabel] = useState("");
  const profile = useQuery<UserProfile>({ queryKey: ["profile"], queryFn: () => apiFetch("/api/v1/profile"), staleTime: 30_000 });
  const custom = customDifficulties(profile.data);
  const clean = label.trim();
  const duplicate = [...DEFAULT_DIFFICULTIES, "moderate", ...custom].some(value => value.toLowerCase() === clean.toLowerCase());
  const save = useMutation({
    mutationFn: (labels: string[]) => saveProfilePreferences({ notification_preferences: { recipe_difficulties: labels } }),
    onSuccess: data => { client.setQueryData(["profile"], data); setLabel(""); }
  });
  const busy = !profile.data || profile.isError || save.isPending;
  return <View style={[styles.section, { borderColor: colors.border }]}>
    <Text style={{ color: colors.ink, fontWeight: "800" }}>Recipe difficulty</Text>
    <Text style={{ color: colors.muted }}>Easy, Medium, Hard</Text>
    {custom.map(value => <View style={styles.row} key={value}>
      <Text style={[styles.label, { color: colors.ink }]}>{value}</Text>
      <Button label="" icon="trash-outline" accessibilityLabel={`Remove difficulty ${value}`} variant="quiet" disabled={busy}
        onPress={() => save.mutate(custom.filter(item => item !== value))} />
    </View>)}
    <View style={styles.row}>
      <TextInput accessibilityLabel="Custom difficulty" placeholder="Custom difficulty" placeholderTextColor={colors.muted} value={label}
        maxLength={32} editable={!busy} onChangeText={setLabel} style={[styles.input, { color: colors.ink, borderColor: colors.border, backgroundColor: colors.surface }]} />
      <Button label="" icon="add" accessibilityLabel="Add difficulty" disabled={busy || !clean || duplicate || custom.length >= 10}
        onPress={() => save.mutate([...custom, clean])} />
    </View>
    {duplicate && clean ? <Text accessibilityRole="alert" style={{ color: colors.muted }}>That difficulty already exists.</Text> : null}
    {custom.length >= 10 ? <Text style={{ color: colors.muted }}>10 custom levels maximum.</Text> : null}
    {save.isSuccess ? <Text accessibilityLiveRegion="polite" style={{ color: colors.basil }}>Difficulty levels saved.</Text> : null}
    {save.isError || profile.isError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>Couldn't save difficulty levels. Try again.</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  section: { borderTopWidth: 1, paddingTop: 16, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 }, label: { flex: 1, minWidth: 0 },
  input: { flex: 1, minWidth: 0, minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12 }
});
