import { useQueryClient } from "@tanstack/react-query";
import { Link, useGlobalSearchParams, usePathname, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/Button";
import { KeyboardFormView } from "@/components/KeyboardFormView";
import { PasswordResetForm } from "@/features/settings/PasswordResetForm";
import { useThemeColors, useThemedStyles, ThemeColors } from "@/components/theme";
import { AuthSessionContext, PasswordSignInContext } from "@/services/session";
import { usePlannerStore } from "@/stores/plannerStore";
import { deviceOffline } from "@/services/offlineStore";
import {
  addAuthChangeListener,
  apiFetch,
  clearAuthTokens,
  getRefreshToken,
  getToken,
  isAuthenticationError,
  reconnectOffline,
  setAuthTokens
} from "@/services/api";
import {
  BiometricSettings,
  authenticateForUnlock,
  getBiometricSettings,
  setBiometricPreference
} from "@/services/biometrics";

type Props = {
  children: ReactNode;
};

const PUBLIC_PATHS = new Set(["/privacy", "/terms"]);
const LEGAL_DOCUMENT_VERSION = "2026-11-19";
type AuthMode = "choice" | "login" | "register" | "reset";

export function AuthGate({ children }: Props) {
  const styles = useThemedStyles(createStyles);
  const Colors = useThemeColors();
  const pathname = usePathname();
  const router = useRouter();
  const params = useGlobalSearchParams<{ reset_token?: string | string[] }>();
  const resetLinkToken = pathname === "/profile" && params.reset_token
    ? typeof params.reset_token === "string" ? params.reset_token : "invalid" : undefined;
  const accountTools = pathname === "/delete-account";
  const queryClient = useQueryClient();
  const [checking, setChecking] = useState(true);
  const [connectionError, setConnectionError] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const sessionCheck = useRef(0);
  const previousEmail = useRef<string | null>(null);
  const passwordSignIn = useContext(PasswordSignInContext);
  const [authMode, setAuthMode] = useState<AuthMode>(accountTools || passwordSignIn ? "login" : "choice");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [status, setStatus] = useState("");
  const [pendingMode, setPendingMode] = useState<"login" | "register" | null>(null);
  const [biometricSettings, setBiometricSettings] = useState<BiometricSettings | null>(null);
  const [enableBiometricAfterAuth, setEnableBiometricAfterAuth] = useState(false);

  const checkSession = useCallback(async () => {
    const check = ++sessionCheck.current;
    if (PUBLIC_PATHS.has(pathname) || resetLinkToken) {
      setConnectionError("");
      setChecking(false);
      return;
    }
    const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
    if (check !== sessionCheck.current) return;
    if (!token && !refreshToken) {
      setConnectionError("");
      const hadSession = Boolean(previousEmail.current);
      if (hadSession) {
        previousEmail.current = null;
        void queryClient.cancelQueries();
        queryClient.clear();
        usePlannerStore.getState().resetSession();
      }
      setAuthenticated(false);
      setSessionEmail(null);
      setSessionUserId(null);
      setAuthMode(current => pathname === "/delete-account" ? "login" : hadSession ? "choice" : current);
      setPassword("");
      setConfirmPassword("");
      setPasswordVisible(false);
      setConfirmPasswordVisible(false);
      setAcceptedLegal(false);
      setStatus("");
      setChecking(false);
      return;
    }
    try {
      if (pathname === "/delete-account" && deviceOffline()) await reconnectOffline({ accountOnly: true });
      const session = await apiFetch<{ email: string; user_id: string }>("/api/v1/auth/status");
      if (check !== sessionCheck.current) return;
      if (previousEmail.current && previousEmail.current !== session.email) {
        queryClient.clear();
        usePlannerStore.getState().resetSession();
      }
      previousEmail.current = session.email;
      setSessionEmail(session.email);
      setSessionUserId(session.user_id ?? null);
      setAuthenticated(true);
      setConnectionError("");
    } catch (error) {
      if (check !== sessionCheck.current) return;
      if (isAuthenticationError(error)) await clearAuthTokens();
      else setConnectionError(error instanceof Error ? error.message : "Unable to check your session. Try again.");
      setAuthenticated(false);
      setSessionEmail(null);
      setSessionUserId(null);
    } finally {
      if (check === sessionCheck.current) setChecking(false);
    }
  }, [pathname, queryClient, resetLinkToken]);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  useEffect(() => addAuthChangeListener(() => void checkSession()), [checkSession]);

  useEffect(() => {
    void getBiometricSettings().then((settings) => {
      setBiometricSettings(settings);
      if (settings.enabled) setEnableBiometricAfterAuth(true);
    }).catch(() => setBiometricSettings(null));
  }, []);

  const normalizedEmail = email.trim();
  const isEmailReady = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);
  const isPasswordReady = password.length >= 8;
  const doPasswordsMatch = confirmPassword.length > 0 && confirmPassword === password;
  const canLogin = normalizedEmail.length > 3 && password.length > 0 && pendingMode === null;
  const canRegister = isEmailReady && isPasswordReady && doPasswordsMatch && acceptedLegal && pendingMode === null;
  const canOfferBiometricOptIn =
    Platform.OS !== "web" &&
    Boolean(biometricSettings?.supported) &&
    authMode !== "choice" &&
    !biometricSettings?.enabled;
  const registerRequirements = [
    { label: "Enter a valid email address.", met: isEmailReady },
    { label: "Use at least 8 password characters.", met: isPasswordReady },
    { label: "Confirm that both passwords match.", met: doPasswordsMatch },
    { label: "Accept the Privacy Policy and Terms.", met: acceptedLegal }
  ];

  function chooseAuthMode(mode: AuthMode) {
    setStatus("");
    setPasswordVisible(false);
    setConfirmPasswordVisible(false);
    if (mode === "reset") { setPassword(""); setConfirmPassword(""); }
    setAuthMode(mode);
  }

  async function authenticate(mode: "login" | "register") {
    if (mode === "register" && !canRegister) {
      if (!isEmailReady) {
        setStatus("Enter a valid email address before creating an account.");
      } else if (!isPasswordReady) {
        setStatus("Password must be at least 8 characters.");
      } else if (!doPasswordsMatch) {
        setStatus("Passwords must match before creating an account.");
      } else {
        setStatus("Accept the Privacy Policy and Terms of Service before creating an account.");
      }
      return;
    }
    setPendingMode(mode);
    setStatus("");
    try {
      if (deviceOffline()) await reconnectOffline({ accountOnly: true });
      const tokens = await apiFetch<{ access_token: string; refresh_token: string }>(`/api/v1/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify({
          email: normalizedEmail,
          password,
          ...(mode === "register"
            ? {
                privacy_accepted: true,
                terms_accepted: true,
                legal_document_version: LEGAL_DOCUMENT_VERSION
              }
            : {})
        })
      });
      await setAuthTokens(tokens);
      if (
        enableBiometricAfterAuth &&
        biometricSettings?.supported &&
        !biometricSettings.enabled
      ) {
        const approved = await authenticateForUnlock("Enable Biometrics");
        if (approved) {
          await setBiometricPreference(true);
        }
      }
      await checkSession();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to complete authentication.");
    } finally {
      setPendingMode(null);
    }
  }

  const resetting = authMode === "reset" || Boolean(resetLinkToken);
  // Keep navigation mounted during recovery while deferring protected descendants.
  const session = { authenticated: authenticated && !resetting, email: resetting ? null : sessionEmail,
    userId: resetting ? null : sessionUserId };
  if (PUBLIC_PATHS.has(pathname) || (authenticated && !resetting)) {
    return <AuthSessionContext.Provider value={session}>{children}</AuthSessionContext.Provider>;
  }

  const panelTitle =
    resetting ? "Reset password" : authMode === "login" ? "Welcome back" : authMode === "register" ? "Create account" : "Get started";

  return (
    <AuthSessionContext.Provider value={session}>
      {children}
      <SafeAreaView style={styles.overlay}>
        <StatusBar style="light" />
        {checking ? (
          <View style={styles.centered}>
            <ActivityIndicator color="#fff" />
          </View>
        ) : connectionError ? (
          <View style={styles.centered}>
            <Text style={styles.subtitle}>{connectionError}</Text>
            <Button label="Try again" icon="refresh" onPress={async () => { setChecking(true); await reconnectOffline({ accountOnly: accountTools }); await checkSession(); }} />
            <Button label="Switch account" icon="swap-horizontal" onPress={() => void clearAuthTokens()} />
          </View>
        ) : (
          <KeyboardFormView style={styles.keyboard}>
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
              <View style={styles.hero}>
                <BrandLogo size={94} framed />
                <Text style={styles.kicker}>Dinner Swipe</Text>
                <Text style={styles.title}>{accountTools ? "Delete your Dinner Swipe account" : "Plan dinners everyone can vote on."}</Text>
                <Text style={styles.subtitle}>
                  {accountTools ? "Sign in to request account and data deletion. A subscription is not required." : "Save recipes, build your week, and share group picks without the spreadsheet."}
                </Text>
              </View>
              <View style={styles.panel}>
                <Text style={styles.panelTitle}>{panelTitle}</Text>
                {resetting ? <PasswordResetForm key={resetLinkToken ?? "request"} email={email} token={resetLinkToken}
                  onBack={() => {
                    if (resetLinkToken) router.replace("/");
                    chooseAuthMode("login");
                  }}
                  onComplete={async () => {
                    setAuthenticated(false);
                    setSessionEmail(null);
                    setSessionUserId(null);
                    previousEmail.current = null;
                    await queryClient.cancelQueries();
                    await clearAuthTokens();
                    queryClient.clear();
                    usePlannerStore.getState().resetSession();
                  }} /> : <>
                {authMode === "choice" ? (
                  <View style={styles.actions}>
                    <Button
                      label="Log in"
                      icon="log-in"
                      variant="primary"
                      onPress={() => chooseAuthMode("login")}
                    />
                    <Button
                      label="Create account"
                      icon="person-add"
                      onPress={() => chooseAuthMode("register")}
                    />
                  </View>
                ) : (
                  <>
                    <TextInput
                      autoCapitalize="none"
                      autoComplete="email"
                      accessibilityLabel="Email"
                      keyboardType="email-address"
                      textContentType="username"
                      value={email}
                      onChangeText={setEmail}
                      placeholder="Email"
                      placeholderTextColor="#9b928b"
                      style={styles.input}
                    />
                    <View style={[styles.input, styles.passwordField]}>
                      <TextInput
                        accessibilityLabel="Password"
                        autoComplete={authMode === "login" ? "password" : "new-password"}
                        autoCapitalize="none"
                        autoCorrect={false}
                        secureTextEntry={!passwordVisible}
                        textContentType={authMode === "login" ? "password" : "newPassword"}
                        value={password}
                        onChangeText={setPassword}
                        placeholder={authMode === "login" ? "Password" : "Create password"}
                        placeholderTextColor="#9b928b"
                        style={styles.passwordInput}
                      />
                      <Button label="" icon={passwordVisible ? "eye-off-outline" : "eye-outline"} variant="quiet"
                        accessibilityLabel={passwordVisible ? "Hide password" : "Show password"}
                        onPress={() => setPasswordVisible(visible => !visible)} />
                    </View>
                    {authMode === "register" ? (
                      <>
                        <View style={[styles.input, styles.passwordField]}>
                          <TextInput
                            accessibilityLabel="Confirm password"
                            autoComplete="new-password"
                            autoCapitalize="none"
                            autoCorrect={false}
                            secureTextEntry={!confirmPasswordVisible}
                            textContentType="newPassword"
                            value={confirmPassword}
                            onChangeText={setConfirmPassword}
                            placeholder="Confirm password"
                            placeholderTextColor="#9b928b"
                            style={styles.passwordInput}
                          />
                          <Button label="" icon={confirmPasswordVisible ? "eye-off-outline" : "eye-outline"} variant="quiet"
                            accessibilityLabel={confirmPasswordVisible ? "Hide confirm password" : "Show confirm password"}
                            onPress={() => setConfirmPasswordVisible(visible => !visible)} />
                        </View>
                        <Text style={styles.helperText}>
                          Complete each requirement below to create your account.
                        </Text>
                        <View style={styles.requirements} accessibilityLabel="Account creation requirements">
                          {registerRequirements.map((requirement) => (
                            <View key={requirement.label} style={styles.requirementRow}>
                              <View style={[styles.requirementMark, requirement.met ? styles.requirementMarkMet : null]}>
                                {requirement.met ? <Text style={styles.requirementCheck}>✓</Text> : null}
                              </View>
                              <Text style={[styles.requirementText, requirement.met ? styles.requirementTextMet : null]}>
                                {requirement.label}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </>
                    ) : null}
                    {canOfferBiometricOptIn ? (
                      <View style={styles.biometricRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.biometricTitle}>Enable Biometrics</Text>
                        </View>
                        <Switch
                          accessibilityLabel="Enable Biometrics"
                          value={enableBiometricAfterAuth}
                          onValueChange={setEnableBiometricAfterAuth}
                          thumbColor={enableBiometricAfterAuth ? Colors.accent : Colors.surface}
                          trackColor={{ false: Colors.border, true: Colors.accentTrack }}
                        />
                      </View>
                    ) : null}
                  </>
                )}
                {authMode === "login" ? (
                  <>
                  <Button
                    label="Sign in"
                    icon="log-in"
                    variant="primary"
                    disabled={!canLogin || pendingMode === "login"}
                    onPress={() => void authenticate("login")}
                  />
                  <Button label="Forgot password?" icon="key-outline" variant="quiet"
                    disabled={pendingMode !== null} onPress={() => chooseAuthMode("reset")} />
                  </>
                ) : null}
                {authMode === "register" ? (
                  <>
                    <Button
                      label="Create account"
                      icon="person-add"
                      variant="primary"
                      disabled={!canRegister || pendingMode === "register"}
                      onPress={() => void authenticate("register")}
                    />
                    <Pressable
                      accessibilityLabel="Accept Privacy Policy and Terms of Service"
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: acceptedLegal }}
                      onPress={() => setAcceptedLegal((value) => !value)}
                      style={styles.consentRow}
                    >
                      <View style={[styles.checkbox, acceptedLegal ? styles.checkboxChecked : null]}>
                        {acceptedLegal ? <Text style={styles.checkmark}>✓</Text> : null}
                      </View>
                      <Text style={styles.consentText}>I agree before creating an account.</Text>
                    </Pressable>
                  </>
                ) : null}
                {authMode !== "choice" && !accountTools ? (
                  <Button
                    label={authMode === "login" ? "Create account instead" : "Log in instead"}
                    icon={authMode === "login" ? "person-add" : "log-in"}
                    onPress={() => chooseAuthMode(authMode === "login" ? "register" : "login")}
                  />
                ) : null}
                <View style={styles.legalTextRow}>
                  <Text style={styles.legalText}>Review the </Text>
                  <Link href="/privacy" style={styles.legalLink}>
                    Privacy Policy
                  </Link>
                  <Text style={styles.legalText}> and </Text>
                  <Link href="/terms" style={styles.legalLink}>
                    Terms
                  </Link>
                  <Text style={styles.legalText}>.</Text>
                </View>
                {status ? <Text style={styles.status}>{status}</Text> : null}
                </>}
              </View>
            </ScrollView>
          </KeyboardFormView>
        )}
      </SafeAreaView>
    </AuthSessionContext.Provider>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
  overlay: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: Colors.accent, zIndex: 20 },
  keyboard: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", alignItems: "center", padding: 20, gap: 20 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: Colors.accent },
  hero: { alignItems: "center", gap: 9, width: "100%", maxWidth: 520 },
  kicker: { color: "#fff", fontWeight: "900", textTransform: "uppercase", fontSize: 12 },
  title: { color: "#fff", fontSize: 32, fontWeight: "900", textAlign: "center", lineHeight: 37 },
  subtitle: { color: "#ffe6e3", textAlign: "center", lineHeight: 22, maxWidth: 340 },
  panel: { width: "100%", maxWidth: 520, backgroundColor: Colors.surface, borderColor: "#f7d3cf", borderWidth: 1, borderRadius: 8, padding: 16, gap: 12 },
  panelTitle: { color: Colors.ink, fontSize: 19, fontWeight: "900" },
  input: { minHeight: 48, borderRadius: 8, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 12 },
  passwordField: { flexDirection: "row", alignItems: "center", paddingRight: 2 },
  passwordInput: { flex: 1, minWidth: 0, minHeight: 46, paddingVertical: 10, color: Colors.ink },
  actions: { gap: 10 },
  consentRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  checkbox: { width: 24, height: 24, borderRadius: 6, borderWidth: 1, borderColor: Colors.border, alignItems: "center", justifyContent: "center", backgroundColor: Colors.surface },
  checkboxChecked: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  checkmark: { color: "#fff", fontWeight: "900", fontSize: 16, lineHeight: 20 },
  consentText: { color: Colors.ink, fontWeight: "700", flex: 1 },
  legalTextRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  legalText: { color: Colors.muted, lineHeight: 21 },
  legalLink: { color: Colors.accentStrong, fontWeight: "900", lineHeight: 21 },
  helperText: { color: Colors.muted, lineHeight: 20 },
  requirements: { gap: 7, marginTop: -2, marginBottom: 2 },
  requirementRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  requirementMark: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.surface
  },
  requirementMarkMet: { backgroundColor: Colors.basil, borderColor: Colors.basil },
  requirementCheck: { color: "#fff", fontWeight: "900", fontSize: 12, lineHeight: 14 },
  requirementText: { color: Colors.muted, flex: 1, lineHeight: 18, fontSize: 13 },
  requirementTextMet: { color: Colors.ink, fontWeight: "700" },
  biometricRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 8,
    padding: 12,
    backgroundColor: Colors.accentSoft
  },
  biometricTitle: { color: Colors.ink, fontWeight: "900" },
  status: { color: Colors.danger, fontWeight: "700", lineHeight: 20 }
});
