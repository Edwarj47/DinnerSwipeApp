import { useQueryClient } from "@tanstack/react-query";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, AppStateStatus, Platform, StyleSheet, Text, View } from "react-native";

import { BiometricSettings, authenticateForUnlock, getBiometricSettings, isBiometricPromptActive } from "@/services/biometrics";
import { clearAuthTokens, getRefreshToken, getToken } from "@/services/api";
import { PasswordSignInContext } from "@/services/session";
import { usePlannerStore } from "@/stores/plannerStore";
import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/Button";
import { useThemeColors, useThemedStyles, ThemeColors } from "@/components/theme";

type Props = {
  children: ReactNode;
};

type GateState = "checking" | "locked" | "unlocked";

export function BiometricGate({ children }: Props) {
  const styles = useThemedStyles(createStyles);
  const Colors = useThemeColors();
  const queryClient = useQueryClient();
  const [gateState, setGateState] = useState<GateState>("checking");
  const [settings, setSettings] = useState<BiometricSettings | null>(null);
  const [passwordRequest, setPasswordRequest] = useState(0);
  const [checkingReturn, setCheckingReturn] = useState(false);
  const [message, setMessage] = useState("");
  const [appState, setAppState] = useState(AppState.currentState);
  const lastAppState = useRef<typeof AppState.currentState>(AppState.currentState);
  const promptInProgress = useRef(false);
  const autoUnlockAttempted = useRef(false);
  const awaySince = useRef<number | null>(null);
  const promptTransition = useRef(false);
  const gateStateRef = useRef<GateState>("checking");
  const checkVersion = useRef(0);
  const clearingSession = useRef(false);

  const changeState = useCallback((state: GateState) => {
    if (gateStateRef.current !== state) autoUnlockAttempted.current = false;
    gateStateRef.current = state;
    setGateState(state);
  }, []);

  const requirePassword = useCallback(async () => {
    if (clearingSession.current || promptInProgress.current) return;
    clearingSession.current = true;
    checkVersion.current += 1;
    changeState("checking");
    try {
      await clearAuthTokens();
      queryClient.clear();
      usePlannerStore.getState().resetSession();
      awaySince.current = null;
      // A batched checking -> unlocked transition must not reuse the previous AuthGate.
      setPasswordRequest(previous => previous + 1);
      changeState("unlocked");
    } catch {
      setSettings(null);
      setMessage("Unable to clear the saved session. Try again.");
      changeState("locked");
    } finally {
      clearingSession.current = false;
      setCheckingReturn(false);
    }
  }, [changeState, queryClient]);

  const lockIfNeeded = useCallback(async (awayMilliseconds: number | null = null) => {
    if (Platform.OS === "web") {
      changeState("unlocked");
      return;
    }
    if (clearingSession.current) return;
    const version = ++checkVersion.current;
    if (gateStateRef.current === "unlocked") setCheckingReturn(true);
    try {
      const [token, refreshToken, biometricSettings] = await Promise.all([
        getToken(), getRefreshToken(), getBiometricSettings()
      ]);
      if (version !== checkVersion.current) return;
      setSettings(biometricSettings);
      if (token || refreshToken) {
        // A grace period only applies to an already unlocked, still-running session.
        const inGrace = gateStateRef.current === "unlocked" && awayMilliseconds !== null &&
          awayMilliseconds >= 0 && awayMilliseconds < biometricSettings.timeoutMinutes * 60_000;
        if (inGrace) return;
        if (biometricSettings.enabled && biometricSettings.supported) {
          changeState("locked");
        } else {
          await requirePassword();
        }
        return;
      }
      changeState("unlocked");
    } catch {
      if (version !== checkVersion.current) return;
      setSettings(null);
      changeState("locked");
      setMessage("Unable to check device security. Try unlocking again.");
    } finally {
      if (version === checkVersion.current) setCheckingReturn(false);
    }
  }, [changeState, requirePassword]);

  useEffect(() => {
    void lockIfNeeded();
    return () => { checkVersion.current += 1; };
  }, [lockIfNeeded]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      const previousState = lastAppState.current;
      lastAppState.current = nextState;
      setAppState(nextState);
      if (nextState === "inactive" || nextState === "background") {
        awaySince.current ??= Date.now();
        if (isBiometricPromptActive() || promptInProgress.current) promptTransition.current = true;
      }
      if ((previousState === "inactive" || previousState === "background") && nextState === "active") {
        const elapsed = awaySince.current === null ? null : Date.now() - awaySince.current;
        const returningFromPrompt = promptTransition.current;
        awaySince.current = null;
        promptTransition.current = false;
        // Native authentication also emits AppState changes; do not prompt in a loop.
        if (promptInProgress.current || isBiometricPromptActive() ||
          (returningFromPrompt && (previousState === "inactive" || elapsed === null || (elapsed >= 0 && elapsed < 1000)))) return;
        void lockIfNeeded(elapsed);
      }
    });
    return () => subscription.remove();
  }, [lockIfNeeded]);

  const unlock = useCallback(async () => {
    if (promptInProgress.current || AppState.currentState !== "active") return;
    autoUnlockAttempted.current = true;
    checkVersion.current += 1;
    promptInProgress.current = true;
    setMessage("");
    try {
      const unlocked = await authenticateForUnlock();
      if (unlocked && (AppState.currentState as AppStateStatus) !== "background") {
        awaySince.current = null;
        changeState("unlocked");
        return;
      }
      setMessage("Unlock was cancelled or not recognized.");
    } catch {
      setMessage("Unable to unlock. Try again or sign in with your password.");
    } finally {
      promptInProgress.current = false;
    }
  }, [changeState]);

  useEffect(() => {
    if (gateState === "locked" && settings?.enabled && settings.supported && appState === "active" && !autoUnlockAttempted.current) {
      void unlock();
    }
  }, [gateState, settings, appState, unlock]);

  if (gateState === "checking") {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={Colors.accent} />
      </View>
    );
  }

  if (gateState === "locked") {
    return (
      <View style={styles.lockScreen}>
        <BrandLogo size={88} framed />
        <View style={styles.copy}>
          <Text style={styles.title}>Dinner Swipe</Text>
          {settings ? <Text style={styles.subtitle}>Unlock your saved session with {settings.label} authentication.</Text> : null}
        </View>
        <View style={styles.actions}>
          {settings ? <Button label="Unlock" icon="finger-print" variant="primary" onPress={unlock} accessibilityLabel="Unlock Dinner Swipe with biometrics" /> :
            <Button label="Try again" icon="refresh" variant="primary" onPress={() => void lockIfNeeded()} />}
          <Button label="Use password" icon="key" onPress={requirePassword} accessibilityLabel="Clear saved session and sign in with password" />
        </View>
        {message ? <Text style={styles.message}>{message}</Text> : null}
      </View>
    );
  }

  if (Platform.OS === "web") return children;
  // Keep short trips from discarding forms, but shield the app until the check completes.
  return <PasswordSignInContext.Provider key={passwordRequest} value={passwordRequest > 0}>
    <View style={{ flex: 1, display: checkingReturn || appState !== "active" ? "none" : "flex" }}>
      {children}
    </View>
  </PasswordSignInContext.Provider>;
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  centered: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: Colors.background },
  lockScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.background,
    padding: 24,
    gap: 22
  },
  copy: { alignItems: "center", gap: 8, maxWidth: 320 },
  title: { color: Colors.ink, fontSize: 32, fontWeight: "900" },
  subtitle: { color: Colors.muted, textAlign: "center", lineHeight: 22 },
  actions: { width: "100%", maxWidth: 320, gap: 10 },
  message: { color: Colors.accentStrong, fontWeight: "700", textAlign: "center" }
});
