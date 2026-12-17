import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Text, View } from "react-native";

import { Button } from "@/components/Button";
import { useThemeColors } from "@/components/theme";
import { apiFetch } from "@/services/api";

export function VerificationEmailButton({ label = "Resend verification" }: { label?: string }) {
  const colors = useThemeColors();
  const client = useQueryClient();
  const resend = useMutation({
    mutationFn: () => apiFetch<{ status: string; sent: boolean }>("/api/v1/auth/resend-verification", { method: "POST" }),
    onSuccess: async data => {
      if (data.status === "already_verified") {
        await client.invalidateQueries({ queryKey: ["auth-status"] });
        await client.invalidateQueries({ queryKey: ["subscription-status"] });
      }
    }
  });
  const failed = resend.isError || (resend.isSuccess && !resend.data.sent && resend.data.status !== "already_verified");
  return <View style={{ gap: 8 }}>
    <Button label={resend.isPending ? "Sending..." : label} accessibilityLabel={label} icon="mail" disabled={resend.isPending} onPress={() => resend.mutate()} />
    {resend.isPending ? <Text accessibilityLiveRegion="polite" style={{ color: colors.muted }}>Sending verification email...</Text> : null}
    {resend.isSuccess && !failed ? <Text accessibilityLiveRegion="polite" style={{ color: colors.basil }}>
      {resend.data.status === "already_verified" ? "Your email is already verified." : "Verification email sent. Check your inbox or spam folder."}
    </Text> : null}
    {failed ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>
      {resend.error instanceof Error ? resend.error.message : "Couldn't send the email. Try again."}
    </Text> : null}
  </View>;
}
