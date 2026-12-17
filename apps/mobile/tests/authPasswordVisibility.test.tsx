import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { AuthGate } from "@/components/AuthGate";
import { apiFetch } from "@/services/api";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({ usePathname: () => "/", useGlobalSearchParams: () => ({}), useRouter: () => ({ replace: jest.fn() }), Link: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("@/components/BrandLogo", () => ({ BrandLogo: () => null }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: jest.requireActual("react-native").View }));
jest.mock("@/services/biometrics", () => ({ getBiometricSettings: async () => ({ supported: false, enabled: false }) }));
jest.mock("@/services/api", () => ({
  getToken: async () => null, getRefreshToken: async () => null, setAuthTokens: jest.fn(),
  apiFetch: jest.fn(async () => ({ access_token: "fixture-token", refresh_token: "fixture-refresh" })),
  clearAuthTokens: jest.fn(), reconnectOffline: jest.fn(), isAuthenticationError: () => false,
  addAuthChangeListener: () => () => undefined
}));

beforeEach(() => jest.clearAllMocks());

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const screen = render(<QueryClientProvider client={client}><AuthGate><Text>Signed out</Text></AuthGate></QueryClientProvider>);
  return { screen, close: () => { screen.unmount(); client.clear(); } };
}

test("login password visibility preserves the entered value and autofill", async () => {
  const { screen, close } = mount();
  try {
    fireEvent.press(await screen.findByLabelText("Log in"));
    fireEvent.changeText(screen.getByLabelText("Password"), "Fixture-Password9");
    expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(true);
    expect(screen.getByLabelText("Password").props.autoComplete).toBe("password");
    fireEvent.press(screen.getByLabelText("Show password"));
    expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(false);
    expect(screen.getByLabelText("Password").props.value).toBe("Fixture-Password9");
    expect(screen.getByLabelText("Password").props.autoCapitalize).toBe("none");
    expect(screen.getByLabelText("Password").props.autoCorrect).toBe(false);
    fireEvent.press(screen.getByLabelText("Hide password"));
    expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(true);
    expect(apiFetch).not.toHaveBeenCalled();
  } finally { close(); }
});

test("registration fields toggle independently and reset when changing auth forms", async () => {
  const { screen, close } = mount();
  try {
    fireEvent.press(await screen.findByLabelText("Create account"));
    fireEvent.changeText(screen.getByLabelText("Password"), "Fixture-Password9");
    fireEvent.changeText(screen.getByLabelText("Confirm password"), "Fixture-Password9");
    fireEvent.press(screen.getByLabelText("Show confirm password"));
    expect(screen.getByLabelText("Confirm password").props.secureTextEntry).toBe(false);
    expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(true);
    fireEvent.press(screen.getByLabelText("Show password"));
    expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(false);
    fireEvent.press(screen.getByLabelText("Log in instead"));
    expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(true);
    fireEvent.press(screen.getByLabelText("Create account instead"));
    expect(screen.getByLabelText("Password").props.secureTextEntry).toBe(true);
    expect(screen.getByLabelText("Confirm password").props.secureTextEntry).toBe(true);
    expect(screen.getByLabelText("Confirm password").props.value).toBe("Fixture-Password9");
  } finally { close(); }
});

test("revealing registration passwords does not bypass consent or alter submitted credentials", async () => {
  const { screen, close } = mount();
  try {
    fireEvent.press(await screen.findByLabelText("Create account"));
    fireEvent.changeText(screen.getByLabelText("Email"), "fixture@example.com");
    fireEvent.changeText(screen.getByLabelText("Password"), "Fixture-Password9");
    fireEvent.changeText(screen.getByLabelText("Confirm password"), "Fixture-Password9");
    fireEvent.press(screen.getByLabelText("Show password"));
    fireEvent.press(screen.getByLabelText("Show confirm password"));
    fireEvent.press(screen.getByLabelText("Create account"));
    expect(apiFetch).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Accept Privacy Policy and Terms of Service"));
    fireEvent.press(screen.getByLabelText("Create account"));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/api/v1/auth/register", {
      method: "POST", body: JSON.stringify({ email: "fixture@example.com", password: "Fixture-Password9",
        privacy_accepted: true, terms_accepted: true, legal_document_version: "2026-11-19" })
    }));
  } finally { close(); }
});
