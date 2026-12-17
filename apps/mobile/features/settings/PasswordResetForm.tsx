import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { Button } from "@/components/Button";
import { ThemeColors, useThemedStyles } from "@/components/theme";
import { apiFetch, reconnectOffline } from "@/services/api";
import { deviceOffline } from "@/services/offlineStore";

export function PasswordResetForm({ email: initialEmail = "", token, onBack, onComplete }: {
  email?: string; token?: string; onBack: () => void; onComplete: () => Promise<void>;
}) {
  const styles = useThemedStyles(createStyles);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false);
  const [confirmationVisible, setConfirmationVisible] = useState(false);
  const [requestNewLink, setRequestNewLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  const confirming = Boolean(token) && !requestNewLink;
  const invalidToken = confirming && (token!.length < 20 || token!.length > 300);
  const ready = !busy && (confirming
    ? !invalidToken && password.length >= 8 && password.length <= 128 && password === confirmation
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));

  async function submit() {
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      if (deviceOffline()) await reconnectOffline({ accountOnly: true });
      if (confirming) {
        await apiFetch("/api/v1/auth/password-reset/confirm", {
          method: "POST", body: JSON.stringify({ token, password })
        });
        await onComplete();
        setPassword("");
        setConfirmation("");
        setComplete(true);
      } else {
        await apiFetch("/api/v1/auth/password-reset/request", {
          method: "POST", body: JSON.stringify({ email: email.trim() })
        });
        setSent(true);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn't reset your password. Try again.");
    } finally { setBusy(false); }
  }

  return <View style={styles.form}>
    {complete ? <Text accessibilityRole="status" accessibilityLiveRegion="polite" style={styles.message}>
      Password updated. Sign in with your new password.
    </Text> : sent ? <Text accessibilityRole="status" accessibilityLiveRegion="polite" style={styles.message}>
      If an account uses this email, check its inbox for a reset link. Check your spam folder too.
    </Text> : <>
      {confirming ? invalidToken ? <Text accessibilityRole="alert" style={styles.error}>Reset link is invalid or expired.</Text> : <>
        <Text style={styles.message}>Choose a new password with at least 8 characters.</Text>
        <View style={styles.passwordField}>
          <TextInput accessibilityLabel="New password" placeholder="New password" placeholderTextColor={styles.placeholder.color}
            autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword"
            secureTextEntry={!visible} maxLength={128} value={password} onChangeText={setPassword} style={styles.passwordInput} />
          <Button label="" icon={visible ? "eye-off-outline" : "eye-outline"} variant="quiet"
            accessibilityLabel={visible ? "Hide new password" : "Show new password"} onPress={() => setVisible(value => !value)} />
        </View>
        <View style={styles.passwordField}>
          <TextInput accessibilityLabel="Confirm new password" placeholder="Confirm new password" placeholderTextColor={styles.placeholder.color}
            autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword"
            secureTextEntry={!confirmationVisible} maxLength={128} value={confirmation} onChangeText={setConfirmation}
            returnKeyType="done" onSubmitEditing={() => { void submit(); }} style={styles.passwordInput} />
          <Button label="" icon={confirmationVisible ? "eye-off-outline" : "eye-outline"} variant="quiet"
            accessibilityLabel={confirmationVisible ? "Hide confirm new password" : "Show confirm new password"}
            onPress={() => setConfirmationVisible(value => !value)} />
        </View>
      </> : <>
        <Text style={styles.message}>Enter your account email to request a reset link.</Text>
        <TextInput accessibilityLabel="Reset email" placeholder="Email" placeholderTextColor={styles.placeholder.color}
          autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address" textContentType="emailAddress"
          value={email} onChangeText={setEmail} returnKeyType="send" onSubmitEditing={() => { void submit(); }} style={styles.input} />
      </>}
      {!invalidToken ? <Button label={busy ? (confirming ? "Updating password..." : "Sending reset link...") : (confirming ? "Update password" : "Send reset link")}
        accessibilityLabel={confirming ? "Update password" : "Send reset link"} icon={confirming ? "key" : "mail-outline"}
        variant="primary" disabled={!ready} onPress={() => { void submit(); }} /> : null}
      {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
      {confirming ? <Button label="Request a new link" icon="mail-outline" disabled={busy} onPress={() => {
        setRequestNewLink(true); setPassword(""); setConfirmation(""); setVisible(false); setConfirmationVisible(false); setError("");
      }} /> : null}
    </>}
    <Button label="Back to sign in" icon="arrow-back" variant="quiet" disabled={busy} onPress={onBack} />
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  form: { gap: 12 }, message: { color: colors.muted, lineHeight: 22 },
  error: { color: colors.danger, lineHeight: 22 }, placeholder: { color: colors.muted },
  input: { minHeight: 48, borderRadius: 8, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, color: colors.ink },
  passwordField: { flexDirection: "row", alignItems: "center", minHeight: 48, borderRadius: 8, borderWidth: 1, borderColor: colors.border, paddingLeft: 12, paddingRight: 2 },
  passwordInput: { flex: 1, minWidth: 0, minHeight: 46, paddingVertical: 10, color: colors.ink }
});
