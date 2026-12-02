import { StyleSheet, Text, View } from "react-native";
import { ThemeColors, useThemedStyles } from "@/components/theme";

export function sodiumText(value: number) {
  return `${Math.round(value * 100) / 100} mg`;
}

export function SodiumTotal({ value, consumed, missingEntries, limit }: {
  value?: number; consumed: number; missingEntries?: number; limit?: number | null;
}) {
  const styles = useThemedStyles(createStyles);
  const amount = value != null && Number.isFinite(value) ? Math.round(value * 100) / 100 : undefined;
  const missing = missingEntries ?? (value == null ? consumed : 0);
  const known = amount != null && (consumed === 0 || missing < consumed);
  const over = known && limit != null && amount > limit;
  return <View style={styles.section}>
    <View style={styles.row}>
      <Text style={styles.label}>{known && missing ? "Known sodium" : "Sodium"}</Text>
      <Text accessibilityLabel="Sodium total" style={[styles.value, over && styles.over]}>{known ? sodiumText(amount) : "-"}</Text>
    </View>
    {missing > 0 ? <Text style={styles.meta}>Sodium missing for {missing} {missing === 1 ? "entry" : "entries"}. Totals are incomplete.</Text> : null}
    {limit != null ? <Text style={[styles.meta, over && styles.over]}>
      Daily limit: {sodiumText(limit)}{known && !missing ? ` - ${sodiumText(Math.abs(limit - amount))} ${over ? "over" : "remaining"}` : ""}
    </Text> : null}
  </View>;
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  section: { gap: 6, paddingVertical: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  label: { color: Colors.ink, fontWeight: "700", flexShrink: 1 },
  value: { color: Colors.ink, fontSize: 18, fontWeight: "700" },
  meta: { color: Colors.muted, fontSize: 13, lineHeight: 19 },
  over: { color: Colors.danger }
});
