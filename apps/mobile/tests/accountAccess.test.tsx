import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { AuthGate } from "@/components/AuthGate";
import { UserSettingsPanel } from "@/features/settings/UserSettingsPanel";
import { apiFetch, clearAuthTokens, getToken, getRefreshToken, reconnectOffline, setAuthTokens } from "@/services/api";
import { AuthSessionContext, useAuthSession } from "@/services/session";
import { setDeviceOffline } from "@/services/offlineStore";

let mockPath = "/";
const mockParams: { reset_token?: string } = {};
const mockRouter = { replace: jest.fn() };
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({ usePathname: () => mockPath, useGlobalSearchParams: () => mockParams,
  useRouter: () => mockRouter, Link: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("@/components/BrandLogo", () => ({ BrandLogo: () => null }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: jest.requireActual("react-native").View }));
jest.mock("@/services/biometrics", () => ({ getBiometricSettings: async () => ({ supported: false, enabled: false }) }));
jest.mock("@/services/api", () => ({
  getToken: jest.fn(async () => null), getRefreshToken: jest.fn(async () => null), setAuthTokens: jest.fn(),
  apiFetch: jest.fn(), clearAuthTokens: jest.fn(async () => undefined), reconnectOffline: jest.fn(), isAuthenticationError: () => false,
  addAuthChangeListener: () => () => undefined
}));
const request = jest.mocked(apiFetch);
const resetToken = "fixture-reset-token-with-enough-characters";
beforeEach(() => {
  jest.clearAllMocks(); mockPath = "/"; delete mockParams.reset_token;
  mockRouter.replace.mockImplementation(() => { mockPath = "/"; delete mockParams.reset_token; });
  setDeviceOffline(false);
  jest.mocked(getToken).mockResolvedValue(null);
  jest.mocked(getRefreshToken).mockResolvedValue(null);
  jest.mocked(clearAuthTokens).mockResolvedValue(undefined);
  request.mockImplementation(async path => {
    if (path === "/api/v1/auth/status") return { email: "fixture@example.com", user_id: "fixture-user", email_verified: true };
    if (path === "/api/v1/profile") return { household_size: 2, allergens: [], disliked_ingredients: [], notification_preferences: {} };
    return {};
  });
});
afterEach(() => setDeviceOffline(false));
function ProtectedContent() { return useAuthSession().authenticated ? <Text>Protected app</Text> : null; }
function mount(element: React.ReactNode = <AuthGate><Text>Navigation shell</Text><ProtectedContent /></AuthGate>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  const screen = render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  return { ...screen, client, close: () => { screen.unmount(); client.clear(); } };
}

test("forgot password is available without credentials, prefills email and never signs in", async () => {
  const screen = mount();
  try {
    fireEvent.press(await screen.findByLabelText("Log in"));
    fireEvent.changeText(screen.getByLabelText("Email"), "  Fixture@example.com  ");
    fireEvent.press(screen.getByLabelText("Forgot password?"));
    expect(screen.getByLabelText("Reset email").props.value).toBe("  Fixture@example.com  ");
    expect(screen.queryByText("Protected app")).toBeNull();
    fireEvent.press(screen.getByLabelText("Send reset link"));
    await screen.findByText("If an account uses this email, check its inbox for a reset link. Check your spam folder too.");
    expect(request).toHaveBeenCalledWith("/api/v1/auth/password-reset/request", {
      method: "POST", body: JSON.stringify({ email: "Fixture@example.com" })
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(setAuthTokens).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Back to sign in"));
    expect(screen.getByLabelText("Forgot password?")).toBeTruthy();
  } finally { screen.close(); }
});

test("reset request validates email, blocks duplicates and exposes a retryable failure", async () => {
  let reject!: (error: Error) => void;
  request.mockImplementation(() => new Promise((_resolve, fail) => { reject = fail; }));
  const screen = mount();
  try {
    fireEvent.press(await screen.findByLabelText("Log in"));
    fireEvent.press(screen.getByLabelText("Forgot password?"));
    fireEvent.changeText(screen.getByLabelText("Reset email"), "invalid");
    expect(screen.getByLabelText("Send reset link")).toBeDisabled();
    fireEvent.changeText(screen.getByLabelText("Reset email"), "fixture@example.com");
    fireEvent.press(screen.getByLabelText("Send reset link"));
    expect(screen.getByText("Sending reset link...")).toBeTruthy();
    expect(screen.getByLabelText("Send reset link")).toBeDisabled();
    fireEvent.press(screen.getByLabelText("Send reset link"));
    await act(async () => reject(new Error("Connection unavailable. Try again.")));
    await screen.findByText("Connection unavailable. Try again.");
    expect(screen.getByLabelText("Send reset link")).toBeEnabled();
    expect(request).toHaveBeenCalledTimes(1);
  } finally { screen.close(); }
});

test("an emailed reset link works signed out without mounting protected screens or checking a subscription", async () => {
  mockPath = "/profile"; mockParams.reset_token = resetToken;
  const screen = mount();
  try {
    const password = await screen.findByLabelText("New password");
    expect(screen.getByText("Navigation shell")).toBeTruthy();
    expect(screen.queryByText("Protected app")).toBeNull();
    expect(request).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Update password")).toBeDisabled();
    fireEvent.changeText(password, "New-Password9");
    fireEvent.changeText(screen.getByLabelText("Confirm new password"), "different");
    expect(screen.getByLabelText("Update password")).toBeDisabled();
    fireEvent.press(screen.getByLabelText("Show new password"));
    expect(screen.getByLabelText("New password").props.secureTextEntry).toBe(false);
    expect(screen.getByLabelText("Confirm new password").props.secureTextEntry).toBe(true);
    fireEvent.changeText(screen.getByLabelText("Confirm new password"), "New-Password9");
    fireEvent.press(screen.getByLabelText("Update password"));
    await screen.findByText("Password updated. Sign in with your new password.");
    expect(request).toHaveBeenCalledWith("/api/v1/auth/password-reset/confirm", {
      method: "POST", body: JSON.stringify({ token: resetToken, password: "New-Password9" })
    });
    expect(clearAuthTokens).toHaveBeenCalledTimes(1);
    expect(setAuthTokens).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("New password")).toBeNull();
    fireEvent.press(screen.getByLabelText("Back to sign in"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/");
    await screen.findByLabelText("Forgot password?");
  } finally { screen.close(); }
});

test("an in-app reset link hides a previous session and clears its cached data before returning to login", async () => {
  jest.mocked(getToken).mockResolvedValue("fixture-access");
  function SessionContent() { return <Text>{useAuthSession().authenticated ? "Private content" : "Signed-out shell"}</Text>; }
  const screen = mount(<AuthGate><SessionContent /></AuthGate>);
  try {
    await screen.findByText("Private content");
    screen.client.setQueryData(["private-fixture"], { private: true });
    mockPath = "/profile"; mockParams.reset_token = resetToken;
    screen.rerender(<QueryClientProvider client={screen.client}><AuthGate><SessionContent /></AuthGate></QueryClientProvider>);
    fireEvent.changeText(await screen.findByLabelText("New password"), "New-Password9");
    expect(screen.queryByText("Private content")).toBeNull();
    fireEvent.changeText(screen.getByLabelText("Confirm new password"), "New-Password9");
    jest.mocked(clearAuthTokens).mockImplementation(async () => { jest.mocked(getToken).mockResolvedValue(null); });
    fireEvent.press(screen.getByLabelText("Update password"));
    await screen.findByText("Password updated. Sign in with your new password.");
    expect(screen.client.getQueryData(["private-fixture"])).toBeUndefined();
    fireEvent.press(screen.getByLabelText("Back to sign in"));
    await screen.findByLabelText("Forgot password?");
    expect(screen.queryByText("Private content")).toBeNull();
    expect(screen.getByLabelText("Sign in")).toBeTruthy();
  } finally { screen.close(); }
});

test.each(["expired", "malformed"])("a %s link can request a replacement without signing in", async state => {
  mockPath = "/profile"; mockParams.reset_token = state === "expired" ? resetToken : "bad";
  const screen = mount();
  try {
    await screen.findByText("Reset password");
    if (state === "expired") {
      request.mockRejectedValueOnce(new Error("Reset link is invalid or expired"));
      fireEvent.changeText(screen.getByLabelText("New password"), "New-Password9");
      fireEvent.changeText(screen.getByLabelText("Confirm new password"), "New-Password9");
      fireEvent.press(screen.getByLabelText("Update password"));
      await screen.findByText("Reset link is invalid or expired");
      expect(clearAuthTokens).not.toHaveBeenCalled();
    } else expect(screen.queryByLabelText("Update password")).toBeNull();
    fireEvent.press(screen.getByLabelText("Request a new link"));
    expect(screen.getByLabelText("Reset email")).toBeTruthy();
    expect(screen.queryByLabelText("New password")).toBeNull();
  } finally { screen.close(); }
});

test("recovery retries the connection without syncing app data", async () => {
  const screen = mount();
  try {
    fireEvent.press(await screen.findByLabelText("Log in"));
    fireEvent.press(screen.getByLabelText("Forgot password?"));
    fireEvent.changeText(screen.getByLabelText("Reset email"), "fixture@example.com");
    setDeviceOffline(true);
    fireEvent.press(screen.getByLabelText("Send reset link"));
    await screen.findByText(/If an account uses this email/);
    expect(reconnectOffline).toHaveBeenCalledWith({ accountOnly: true });
  } finally { screen.close(); }
});

test.each([false, true])("sign out is visible with all sections collapsed and clears the local session (server unavailable=%s)", async unavailable => {
  const exit = jest.fn();
  if (unavailable) {
    const previous = request.getMockImplementation()!;
    request.mockImplementation((path, init) => path.endsWith("/logout") ? Promise.reject(new Error("Offline")) : previous(path, init));
  }
  const screen = mount(<AuthSessionContext.Provider value={{ authenticated: true, email: "fixture@example.com", userId: "fixture-user" }}>
    <UserSettingsPanel onExit={exit} />
  </AuthSessionContext.Provider>);
  try {
    const signOut = await screen.findByLabelText("Sign out");
    expect(screen.getByLabelText("Expand Account")).toBeTruthy();
    expect(screen.queryByLabelText("Display name")).toBeNull();
    screen.client.setQueryData(["private-fixture"], { private: true });
    fireEvent.press(signOut);
    await waitFor(() => expect(exit).toHaveBeenCalledTimes(1));
    expect(request).toHaveBeenCalledWith("/api/v1/auth/logout", { method: "POST", body: JSON.stringify({ refresh_token: null }) });
    expect(clearAuthTokens).toHaveBeenCalledTimes(1);
    expect(screen.client.getQueryData(["private-fixture"])).toBeUndefined();
  } finally { screen.close(); }
});

test("sign out remains accessible if account details cannot load", async () => {
  request.mockRejectedValue(new Error("Offline"));
  const screen = mount(<AuthSessionContext.Provider value={{ authenticated: true, email: "fixture@example.com", userId: "fixture-user" }}>
    <UserSettingsPanel />
  </AuthSessionContext.Provider>);
  try {
    expect(screen.getByLabelText("Sign out")).toBeTruthy();
    expect(screen.getByLabelText("Expand Account")).toBeTruthy();
  } finally { screen.close(); }
});

test("a signed-in user can request a reset directly with Account details collapsed", async () => {
  const screen = mount(<AuthSessionContext.Provider value={{ authenticated: true, email: "fixture@example.com", userId: "fixture-user" }}>
    <UserSettingsPanel />
  </AuthSessionContext.Provider>);
  try {
    fireEvent.press(screen.getByLabelText("Reset password"));
    await screen.findByText("Check your inbox or spam folder for a reset link.");
    expect(request).toHaveBeenCalledWith("/api/v1/auth/password-reset/request", {
      method: "POST", body: JSON.stringify({ email: "fixture@example.com" })
    });
    expect(screen.getByLabelText("Expand Account")).toBeTruthy();
    expect(screen.queryByLabelText("Password")).toBeNull();
  } finally { screen.close(); }
});
