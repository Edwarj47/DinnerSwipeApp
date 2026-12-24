import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useThemeColors } from "./theme";

type Option<T extends string> = { value: T; label: string };

export function ChoiceField<T extends string>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: readonly Option<T>[]; onChange: (value: T) => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const colors = useThemeColors();
  const selected = options.find(item => item.value === value)?.label ?? value;
  return <View style={{ gap: 5 }}>
    <Text style={{ fontWeight: "700", color: colors.ink, fontSize: 13 }}>{label}</Text>
    <View style={{ borderColor: open ? colors.accent : colors.border, borderWidth: 1, borderRadius: 8, backgroundColor: colors.surface }}>
      <Pressable accessibilityRole="button" accessibilityLabel={label + ": " + selected} accessibilityState={{ expanded: open, disabled }}
        disabled={disabled} onPress={() => setOpen(!open)} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, minHeight: 46 }}>
        <Text style={{ flex: 1, color: colors.ink, fontSize: 16 }}>{selected}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
      </Pressable>
      {open ? options.map(item => <Pressable key={item.value} disabled={disabled} accessibilityRole="radio" accessibilityState={{ checked: item.value === value }}
        onPress={() => { setOpen(false); onChange(item.value); }}
        style={{ flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderColor: colors.border, paddingHorizontal: 12, minHeight: 44 }}>
        <Text style={{ flex: 1, color: colors.ink }}>{item.label}</Text>
        {item.value === value ? <Ionicons name="checkmark" color={colors.basil} size={20} /> : null}
      </Pressable>) : null}
    </View>
  </View>;
}
