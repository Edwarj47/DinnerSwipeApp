import * as Linking from "expo-linking";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useThemeColors } from "@/components/theme";

export function SubscriptionDisclosures() {
  const colors = useThemeColors();
  const [failed, setFailed] = useState(false);
  const open = async (path: string) => {
    setFailed(false);
    try { await Linking.openURL(`https://dinner.dcss.dev/${path}`); }
    catch { setFailed(true); }
  };
  return <View style={{ gap: 4 }}>
    <Text style={{ color: colors.muted }}>Paid subscriptions renew monthly until cancelled. Price and applicable tax are shown before purchase.</Text>
    <View style={{ flexDirection: "row", gap: 20, flexWrap: "wrap" }}>
      <Pressable accessibilityRole="link" accessibilityLabel="Subscription terms of service" onPress={() => { void open("terms"); }} style={{ minHeight: 44, justifyContent: "center" }}>
        <Text style={{ color: colors.basil, textDecorationLine: "underline" }}>Terms of service</Text>
      </Pressable>
      <Pressable accessibilityRole="link" accessibilityLabel="Subscription privacy policy" onPress={() => { void open("privacy"); }} style={{ minHeight: 44, justifyContent: "center" }}>
        <Text style={{ color: colors.basil, textDecorationLine: "underline" }}>Privacy policy</Text>
      </Pressable>
    </View>
    {failed ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>Couldn't open the page. Find it in Account settings.</Text> : null}
  </View>;
}
