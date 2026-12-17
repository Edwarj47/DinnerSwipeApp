import { BottomTabBarHeightContext } from "expo-router/js-tabs";
import { ReactNode, useCallback, useContext, useRef } from "react";
import { Platform, ScrollView, StyleSheet, View, ViewInstance, ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Colors } from "@/components/theme";
import { OfflineStatusBar } from "@/components/OfflineStatusBar";
import { revealTourTarget, TourScrollContext, useGuidedTour } from "@/features/onboarding/TourContext";
import { TourTarget } from "@/features/onboarding/TourTarget";
import { KeyboardFormView } from "./KeyboardFormView";
import { SettingsButton } from "@/features/settings/SettingsContext";

type Props = {
  children: ReactNode;
  scroll?: boolean;
  contentWidth?: number;
  onViewportLayout?: (height: number) => void;
  header?: ReactNode;
};

export function Screen({ children, scroll = true, contentWidth, onViewportLayout, header }: Props) {
  const tour = useGuidedTour();
  const tabBarHeight = useContext(BottomTabBarHeightContext);
  const contentRef = useRef<ViewInstance>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const canScroll = scroll;
  const reveal = useCallback((node: ViewInstance) => revealTourTarget(node, contentRef.current, scrollRef.current), []);
  const content = <View ref={contentRef} testID="screen-content" collapsable={false} onLayout={!canScroll && onViewportLayout ? event => onViewportLayout(event.nativeEvent.layout.height) : undefined} style={[styles.content, tabBarHeight !== undefined && { paddingBottom: 16 }, contentWidth !== undefined && { width: "100%", maxWidth: contentWidth, alignSelf: "center" }, !canScroll && { flex: 1, minHeight: 0, paddingBottom: 12 }]}>{children}</View>;
  const heading = header ? <View testID="screen-header" style={[styles.header, contentWidth !== undefined && { width: "100%", maxWidth: contentWidth, alignSelf: "center" }]}>
    <View style={styles.headerContent}>{header}</View><SettingsButton />
  </View> : null;
  return (
    <TourScrollContext.Provider value={reveal}>
      <SafeAreaView style={styles.root} edges={tabBarHeight !== undefined ? tour ? ["left", "right"] : ["top", "left", "right"] : tour ? ["left", "right", "bottom"] : undefined}>
        <KeyboardFormView>
        <OfflineStatusBar />
        {heading && tour?.step.targetId === "experience-switch" ? <View style={contentWidth !== undefined ? { width: "100%", maxWidth: contentWidth, alignSelf: "center" } : undefined}>
          <TourTarget id="experience-switch">{heading}</TourTarget>
        </View> : heading}
        {canScroll ? <ScrollView ref={scrollRef} testID="screen-scroll" onLayout={onViewportLayout ? event => onViewportLayout(event.nativeEvent.layout.height) : undefined} style={styles.scroll} contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={Platform.OS === "web"} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">{content}</ScrollView> : content}
        </KeyboardFormView>
      </SafeAreaView>
    </TourScrollContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, backgroundColor: Colors.background },
  scroll: { flex: 1, minHeight: 0 },
  content: { flexGrow: 1, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 96 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 2 },
  headerContent: { flex: 1, minWidth: 0 }
});
