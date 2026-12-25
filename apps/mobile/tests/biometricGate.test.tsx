import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { AppState, AppStateStatus, Platform, Text } from "react-native";

import { AuthGate } from "@/components/AuthGate";
import { BiometricGate } from "@/components/BiometricGate";
import { useAuthSession } from "@/services/session";
import { getBiometricSettings, setBiometricPreference, setBiometricTimeout } from "@/services/biometrics";
import { apiFetch, clearAuthTokens, getToken, getRefreshToken, setAuthTokens } from "@/services/api";

jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({ usePathname: () => "/", useGlobalSearchParams: () => ({}), useRouter: () => ({}), Link: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: jest.requireActual("react-native").View }));
jest.mock("@/components/BrandLogo", () => ({ BrandLogo: () => null }));
jest.mock("@/services/api", () => ({
  getToken: jest.fn().mockResolvedValue("fixture-token"),
  getRefreshToken: jest.fn().mockResolvedValue("fixture-refresh"),
  clearAuthTokens: jest.fn(), setAuthTokens: jest.fn(), apiFetch: jest.fn(),
  addAuthChangeListener: () => () => undefined
}));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn() }));
jest.mock("expo-local-authentication", () => ({
  AuthenticationType: { FACIAL_RECOGNITION: 2, FINGERPRINT: 1, IRIS: 3 },
  hasHardwareAsync: jest.fn().mockResolvedValue(true),
  isEnrolledAsync: jest.fn().mockResolvedValue(true),
  supportedAuthenticationTypesAsync: jest.fn().mockResolvedValue([1]),
  authenticateAsync: jest.fn()
}));

let now = 100_000;
let onState: (state: AppStateStatus) => void;
let storage: Map<string, string>;
const authenticate = jest.mocked(LocalAuthentication.authenticateAsync);
beforeEach(async () => {
  now = 100_000;
  storage = new Map();
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async key => storage.get(key) ?? null);
  jest.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => { storage.set(key, value); });
  authenticate.mockReset().mockResolvedValue({ success: true });
  jest.mocked(getToken).mockResolvedValue("fixture-token");
  jest.mocked(getRefreshToken).mockResolvedValue("fixture-refresh");
  jest.mocked(clearAuthTokens).mockReset().mockImplementation(async () => {
    jest.mocked(getToken).mockResolvedValue(null);
    jest.mocked(getRefreshToken).mockResolvedValue(null);
  });
  jest.mocked(apiFetch).mockReset();
  jest.mocked(LocalAuthentication.isEnrolledAsync).mockResolvedValue(true);
  jest.spyOn(Date, "now").mockImplementation(() => now);
  AppState.currentState = "active";
  jest.spyOn(AppState, "addEventListener").mockImplementation((_, callback) => {
    onState = callback;
    return { remove: jest.fn() };
  });
  await setBiometricPreference(true);
});
afterEach(() => jest.restoreAllMocks());

function PrivateContent() {
  return useAuthSession().authenticated ? <Text>Private meals</Text> : null;
}
function mount(child = <Text>Private meals</Text>) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  return render(<QueryClientProvider client={client}><BiometricGate>{child}</BiometricGate></QueryClientProvider>);
}
async function transition(state: AppStateStatus, elapsed = 0) {
  now += elapsed;
  await act(async () => { AppState.currentState = state; onState(state); });
}

test("five-minute default persists and returning from a store does not prompt again", async () => {
  expect((await getBiometricSettings()).timeoutMinutes).toBe(5);
  const screen = mount();
  await screen.findByText("Private meals");
  expect(authenticate).toHaveBeenCalledTimes(1);
  await transition("inactive");
  await transition("background", 120_000);
  await transition("active", 179_999);
  expect(screen.getByText("Private meals")).toBeTruthy();
  expect(authenticate).toHaveBeenCalledTimes(1);
  screen.unmount();
}, 20_000);

test("elapsed time starts at inactive, not the later background event; cancellation stays locked", async () => {
  const screen = mount();
  await screen.findByText("Private meals");
  authenticate.mockResolvedValue({ success: false, error: "user_cancel" });
  await transition("inactive");
  await transition("background", 120_000);
  await transition("active", 180_000);
  await screen.findByText("Unlock was cancelled or not recognized.");
  expect(authenticate).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Private meals")).toBeNull();
  await transition("background");
  await transition("active", 100);
  expect(screen.queryByText("Private meals")).toBeNull();
  authenticate.mockResolvedValue({ success: true });
  fireEvent.press(screen.getByLabelText("Unlock Dinner Swipe with biometrics"));
  await screen.findByText("Private meals");
});

test("timeout choices persist and a fresh launch still locks within the grace period", async () => {
  await setBiometricTimeout(15);
  expect((await getBiometricSettings()).timeoutMinutes).toBe(15);
  const screen = mount();
  await screen.findByText("Private meals");
  await transition("background");
  await transition("active", 300_000);
  expect(authenticate).toHaveBeenCalledTimes(1);
  screen.unmount();
  const fresh = mount();
  await fresh.findByText("Private meals");
  expect(authenticate).toHaveBeenCalledTimes(2);
});

test("immediate mode locks on return but the native prompt does not cause another unlock", async () => {
  await setBiometricTimeout(0);
  authenticate.mockImplementation(async () => {
    AppState.currentState = "inactive";
    onState("inactive");
    AppState.currentState = "active";
    onState("active");
    return { success: true };
  });
  const screen = mount();
  await screen.findByText("Private meals");
  expect(authenticate).toHaveBeenCalledTimes(1);
  await transition("background");
  await transition("active", 10);
  await waitFor(() => expect(authenticate).toHaveBeenCalledTimes(2));
  await screen.findByText("Private meals");
});

test("secure storage or authentication failures never expose saved content", async () => {
  jest.mocked(SecureStore.getItemAsync).mockRejectedValue(new Error("Storage unavailable"));
  const screen = mount();
  await screen.findByText("Unable to check device security. Try unlocking again.");
  expect(screen.queryByText("Private meals")).toBeNull();
  expect(authenticate).not.toHaveBeenCalled();
});

test("foreground arriving just after authentication succeeds does not relock immediately", async () => {
  await setBiometricTimeout(0);
  authenticate.mockImplementation(async () => {
    AppState.currentState = "inactive";
    onState("inactive");
    return { success: true };
  });
  const screen = mount();
  await screen.findByText("Private meals", { includeHiddenElements: true });
  expect(screen.queryByText("Private meals")).toBeNull();
  await transition("active", 200);
  expect(authenticate).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Private meals")).toBeTruthy();
});

test.each(["disabled", "unenrolled", "refresh only"])("saved sessions require a password when biometrics are %s", async reason => {
  await setBiometricPreference(reason === "unenrolled");
  if (reason === "unenrolled") jest.mocked(LocalAuthentication.isEnrolledAsync).mockResolvedValue(false);
  if (reason === "refresh only") jest.mocked(getToken).mockResolvedValue(null);
  storage.set("dinnerSwipeBiometricTimeoutMinutes", "invalid");
  expect((await getBiometricSettings()).timeoutMinutes).toBe(5);
  const screen = mount(<AuthGate><PrivateContent /></AuthGate>);
  await screen.findByLabelText("Password");
  expect(screen.queryByText("Private meals")).toBeNull();
  expect(apiFetch).not.toHaveBeenCalled();
  expect(clearAuthTokens).toHaveBeenCalledTimes(1);
  expect(authenticate).not.toHaveBeenCalled();
});

test("password sign-in survives a brief switch and locks at the selected timeout", async () => {
  await setBiometricPreference(false);
  await setBiometricTimeout(1);
  jest.mocked(apiFetch).mockImplementation(async path => path.endsWith("/login")
    ? { access_token: "fixture" } : { email: "test@example.com", user_id: "fixture" });
  jest.mocked(setAuthTokens).mockImplementationOnce(async () => {
    jest.mocked(getToken).mockResolvedValue("fixture");
  });
  const screen = mount(<AuthGate><PrivateContent /></AuthGate>);
  fireEvent.changeText(await screen.findByLabelText("Email"), "test@example.com");
  fireEvent.changeText(screen.getByLabelText("Password"), "some-password");
  fireEvent.press(screen.getByLabelText("Sign in"));
  await screen.findByText("Private meals");
  await transition("background");
  await transition("active", 59_999);
  expect(screen.getByText("Private meals")).toBeTruthy();
  await transition("background");
  await transition("active", 60_000);
  await screen.findByLabelText("Password");
  expect(screen.queryByText("Private meals")).toBeNull();
  expect(clearAuthTokens).toHaveBeenCalledTimes(2);
  expect(authenticate).not.toHaveBeenCalled();
});

test("a failed password fallback never exposes private content", async () => {
  await setBiometricPreference(false);
  jest.mocked(clearAuthTokens).mockRejectedValueOnce(new Error("Storage unavailable"));
  const screen = mount();
  await screen.findByText("Unable to clear the saved session. Try again.");
  expect(screen.queryByText("Private meals")).toBeNull();
  expect(authenticate).not.toHaveBeenCalled();
});

test("web keeps cookie session handling separate from the native lock", async () => {
  const platform = Platform.OS;
  try {
    Object.defineProperty(Platform, "OS", { configurable: true, value: "web" });
    const screen = mount();
    await screen.findByText("Private meals");
    expect(clearAuthTokens).not.toHaveBeenCalled();
    expect(authenticate).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(Platform, "OS", { configurable: true, value: platform });
  }
});

test.each(["background", "inactive", null] as const)("cold launch in %s waits for active before unlocking", async initialState => {
  AppState.currentState = initialState as AppStateStatus;
  const screen = mount();
  try {
    await screen.findByLabelText("Unlock Dinner Swipe with biometrics");
    expect(authenticate).not.toHaveBeenCalled();
    expect(screen.queryByText("Private meals")).toBeNull();
    await transition("active");
    await screen.findByText("Private meals");
    expect(authenticate).toHaveBeenCalledTimes(1);
  } finally { screen.unmount(); }
});

test("a long native prompt transition does not immediately relock successful authentication", async () => {
  await setBiometricTimeout(0);
  authenticate.mockImplementation(async () => {
    AppState.currentState = "inactive";
    onState("inactive");
    now += 20_000;
    return { success: true };
  });
  const screen = mount();
  try {
    await screen.findByText("Private meals", { includeHiddenElements: true });
    expect(screen.queryByText("Private meals")).toBeNull();
    await transition("active");
    expect(screen.getByText("Private meals")).toBeTruthy();
    expect(authenticate).toHaveBeenCalledTimes(1);
  } finally { screen.unmount(); }
});

test("password fallback clears the saved session without switching off biometrics", async () => {
  authenticate.mockResolvedValue({ success: false, error: "system_cancel" });
  const screen = mount();
  try {
    await screen.findByText("Unlock was cancelled or not recognized.");
    fireEvent.press(screen.getByLabelText("Clear saved session and sign in with password"));
    await waitFor(() => expect(clearAuthTokens).toHaveBeenCalledTimes(1));
    await screen.findByText("Private meals");
    expect((await getBiometricSettings()).enabled).toBe(true);
  } finally { screen.unmount(); }
});

test("cancellation followed by a delayed active event does not loop native prompts", async () => {
  authenticate.mockImplementation(async () => {
    AppState.currentState = "inactive";
    onState("inactive");
    return { success: false, error: "user_cancel" };
  });
  const screen = mount();
  try {
    await screen.findByText("Unlock was cancelled or not recognized.");
    await transition("active", 2000);
    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Private meals")).toBeNull();
    authenticate.mockResolvedValue({ success: true });
    fireEvent.press(screen.getByLabelText("Unlock Dinner Swipe with biometrics"));
    await screen.findByText("Private meals");
    expect(authenticate).toHaveBeenCalledTimes(2);
  } finally { screen.unmount(); }
});
