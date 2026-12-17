import { ReactNode, useEffect, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Platform, StyleProp, StyleSheet, View, ViewStyle } from "react-native";

import { Button } from "./Button";
import { useThemeColors } from "./theme";

export function KeyboardFormView({ children, style, active = true }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; active?: boolean;
}) {
  const colors = useThemeColors();
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return <KeyboardAvoidingView testID="keyboard-form" style={styles.root} enabled={active && Platform.OS !== "web"}
    behavior={Platform.OS === "ios" ? "padding" : "height"}>
    <View style={[styles.root, style]}>{children}</View>
    {active && keyboardVisible && Platform.OS !== "web" ? <View style={[styles.toolbar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Button label="Done" icon="chevron-down" variant="quiet" accessibilityLabel="Dismiss keyboard" onPress={Keyboard.dismiss} />
    </View> : null}
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  toolbar: { width: "100%", flexShrink: 0, borderTopWidth: 1, paddingHorizontal: 12, alignItems: "flex-end" }
});
