import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import * as Crypto from "expo-crypto";
import { expireNutrition, hasTemporaryNutrition } from "./temporaryNutrition";
import { clearPlanningReminders } from "./planningReminders";
import { Household, MacroConfirmation, PremiumStatus } from "./types";
import { apiErrorDetails } from "./apiErrors";
import { cacheable, changeOffline, deviceOffline, findMacro, loadOffline, macroAfter, offlineAccess, offlineOwner,
  OfflineEdit, overlay, readOffline, setDeviceOffline, setOfflineOwner, useOfflineStatus } from "./offlineStore";
import { forgetOfflineSession } from "./offlineStore";
import { observeTutorialResponse } from "./tutorialProgress";

export const API_URL =
  (Platform.OS === "web" && typeof window !== "undefined"
    ? (__DEV__ ? process.env.EXPO_PUBLIC_API_URL ?? window.location.origin : window.location.origin)
    : process.env.EXPO_PUBLIC_API_URL ?? "http://127.0.0.1:8108");
const ACCESS_TOKEN_KEY = "dinnerSwipeAccessToken";
const REFRESH_TOKEN_KEY = "dinnerSwipeRefreshToken";
const OFFLINE_OWNER_KEY = "dinnerSwipeOfflineOwner";
const WEB_SESSION_KEY = "dinnerSwipeWebSession";
const COOKIE_SESSION = "cookie-session";
let webAccess: string | null = null;
let webRefresh: string | null = null;
let webMigration: Promise<void> | null = null;
let sessionEpoch = 0;
let syncInFlight: Promise<void> | null = null;
export class ApiError extends Error {
  constructor(message: string, public status: number, public retryAfterSeconds?: number, public code?: string) { super(message); }
}
export class ConnectionError extends Error {}
export function isAuthenticationError(error: unknown) { return error instanceof ApiError && error.status === 401; }
const authListeners = new Set<() => void>();
let refreshInFlight: Promise<boolean> | null = null;

export type AuthTokenPair = {
  access_token: string;
  refresh_token?: string;
  token_type?: string;
  web_session?: boolean;
};

function webStorage() {
  if (Platform.OS !== "web" || typeof window === "undefined") return undefined;
  return window.localStorage;
}

async function setStorageItem(key: string, value: string) {
  if (Platform.OS === "web") {
    webStorage()?.setItem(key, value);
  } else {
    await SecureStore.setItemAsync(key, value);
  }
}

async function getStorageItem(key: string) {
  if (Platform.OS === "web") {
    return webStorage()?.getItem(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
}

async function deleteStorageItem(key: string) {
  if (Platform.OS === "web") {
    webStorage()?.removeItem(key);
  } else {
    await SecureStore.deleteItemAsync(key);
  }
}

function emitAuthChanged() {
  for (const listener of authListeners) {
    listener();
  }
}

export function addAuthChangeListener(listener: () => void) {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

export async function setAuthTokens(tokens: AuthTokenPair, refreshing = false) {
  if (!refreshing) {
    sessionEpoch++;
    const previousOwner = offlineOwner() ?? await getStorageItem(OFFLINE_OWNER_KEY);
    if (previousOwner) await forgetOfflineSession(previousOwner).catch(() => undefined);
    setOfflineOwner(null);
    await deleteStorageItem(OFFLINE_OWNER_KEY);
  }
  if (Platform.OS === "web") {
    webAccess = tokens.web_session ? null : tokens.access_token;
    webRefresh = tokens.web_session ? null : tokens.refresh_token ?? null;
    if (tokens.web_session) webStorage()?.setItem(WEB_SESSION_KEY, "1");
    else webStorage()?.removeItem(WEB_SESSION_KEY);
    await deleteStorageItem(ACCESS_TOKEN_KEY);
    await deleteStorageItem(REFRESH_TOKEN_KEY);
  } else {
    await setStorageItem(ACCESS_TOKEN_KEY, tokens.access_token);
    if (tokens.refresh_token) await setStorageItem(REFRESH_TOKEN_KEY, tokens.refresh_token);
  }
  emitAuthChanged();
}

export async function setToken(token: string) {
  if (Platform.OS === "web") webAccess = token;
  else await setStorageItem(ACCESS_TOKEN_KEY, token);
  emitAuthChanged();
}

export async function getToken() {
  if (Platform.OS === "web") {
    if (webStorage()?.getItem(ACCESS_TOKEN_KEY) || webStorage()?.getItem(REFRESH_TOKEN_KEY)) {
      webMigration ??= (async () => {
        webAccess = webStorage()?.getItem(ACCESS_TOKEN_KEY) ?? null;
        webRefresh = webStorage()?.getItem(REFRESH_TOKEN_KEY) ?? null;
        await Promise.all([deleteStorageItem(ACCESS_TOKEN_KEY), deleteStorageItem(REFRESH_TOKEN_KEY)]);
        await refreshAuthTokens().catch((error) => { if (!(error instanceof ConnectionError)) throw error; });
      })().finally(() => { webMigration = null; });
      await webMigration;
    }
    return webAccess ?? (webStorage()?.getItem(WEB_SESSION_KEY) ? COOKIE_SESSION : null);
  }
  return getStorageItem(ACCESS_TOKEN_KEY);
}

export async function getRefreshToken() {
  if (Platform.OS === "web") return webStorage()?.getItem(REFRESH_TOKEN_KEY) ?? webRefresh ?? (webStorage()?.getItem(WEB_SESSION_KEY) ? COOKIE_SESSION : null);
  return getStorageItem(REFRESH_TOKEN_KEY);
}

// Presentation-only bootstrap: never refresh tokens, load account data or authorize a session.
export async function getStoredSessionIdentity() {
  const epoch = sessionEpoch;
  const [owner, access, refresh] = await Promise.all([
    getStorageItem(OFFLINE_OWNER_KEY), getStorageItem(ACCESS_TOKEN_KEY), getStorageItem(REFRESH_TOKEN_KEY)
  ]);
  const savedSession = access || refresh || (Platform.OS === "web" &&
    (webAccess || webRefresh || webStorage()?.getItem(WEB_SESSION_KEY)));
  if (epoch !== sessionEpoch || !owner || !savedSession) return null;
  return { owner, isCurrent: () => epoch === sessionEpoch };
}

export async function clearAuthTokens() {
  sessionEpoch++;
  const previousOwner = offlineOwner() ?? await getStorageItem(OFFLINE_OWNER_KEY);
  if (Platform.OS === "web" && webStorage()?.getItem(WEB_SESSION_KEY)) {
    await request("/api/v1/auth/logout", { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } }).catch(() => undefined);
  }
  webAccess = null; webRefresh = null;
  webStorage()?.removeItem(WEB_SESSION_KEY);
  if (previousOwner) await forgetOfflineSession(previousOwner).catch(() => undefined);
  setOfflineOwner(null);
  await clearPlanningReminders().catch(() => undefined);
  await Promise.all([deleteStorageItem(ACCESS_TOKEN_KEY), deleteStorageItem(REFRESH_TOKEN_KEY), deleteStorageItem(OFFLINE_OWNER_KEY)]);
  emitAuthChanged();
}

async function doRefreshAuthTokens() {
  const epoch = sessionEpoch;
  const refreshToken = await getRefreshToken();
  if (!refreshToken) return false;
  const response = await request("/api/v1/auth/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(refreshToken === COOKIE_SESSION ? {} : { refresh_token: refreshToken })
  });
  if (epoch !== sessionEpoch) throw new ApiError("Account changed. Try again.", 409);
  if (!response.ok) {
    if (response.status === 401) {
      await clearAuthTokens();
      return false;
    }
    if (response.status === 429) throw new ConnectionError("Sign-in is temporarily busy. Try again shortly.");
    throw await responseError(response);
  }
  await setAuthTokens((await response.json()) as AuthTokenPair, true);
  return true;
}

export async function refreshAuthTokens() {
  refreshInFlight ??= (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request("dinnerSwipe.sessionRefresh", doRefreshAuthTokens) : doRefreshAuthTokens()).finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

function shouldSetJsonContentType(init: RequestInit) {
  if (!init.body) return true;
  if (typeof FormData !== "undefined" && init.body instanceof FormData) return false;
  return true;
}

async function responseError(response: Response) {
  const body = await response.text();
  const details = apiErrorDetails(body, response.status, response.headers?.get("Retry-After"));
  return new ApiError(details.message, response.status, details.retryAfterSeconds, details.code);
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const epoch = sessionEpoch;
  if (!offlineOwner() && await getToken()) {
    const savedOwner = await getStorageItem(OFFLINE_OWNER_KEY);
    setOfflineOwner(savedOwner);
    if (savedOwner) {
      try { useOfflineStatus.setState({ edits: (await loadOffline(savedOwner)).edits }); }
      catch { useOfflineStatus.setState({ storageError: "Unable to read offline data. Reconnect before editing." }); }
    }
  }
  const owner = offlineOwner();
  const method = init.method?.toUpperCase() ?? "GET";
  // An unrelated service outage must not prevent an online account-deletion request.
  const accountControl = ["/api/v1/auth/account/deletion-request", "/api/v1/auth/account/delete-request",
    "/api/v1/auth/account/deletion", "/api/v1/auth/account/erase"].includes(path);
  const stored = owner ? await loadOffline(owner).catch(() => undefined) : undefined;
  if (epoch !== sessionEpoch) throw new ApiError("Account changed. Try again.", 409);
  if (owner && stored?.subscription?.offline_sync_version === 1 && method !== "GET") {
    let edit = makeOfflineEdit(path, init, stored);
    if (edit) {
      if (!offlineAccess(stored, edit.kind.startsWith("macro_"))) throw new ConnectionError("Reconnect to verify access before saving. Your pending changes are still saved.");
      if (Platform.OS === "web" && !navigator.locks) throw new Error("Offline edits need a browser with secure storage locking. Use the Android app or a current browser.");
      edit = await changeOffline(owner, data => {
        if (owner !== offlineOwner()) throw new Error("Account changed. Try again.");
        const prepared = makeOfflineEdit(path, init, data)!;
        if (!offlineAccess(data, prepared.kind.startsWith("macro_"))) throw new Error("Reconnect to verify your access.");
        macroAfter(prepared);
        data.edits.push(prepared);
        return prepared;
      });
      if (!deviceOffline()) {
        if (edit.kind === "grocery_update") void syncGroceryInBackground(owner, epoch);
        else await syncOffline();
      }
      return (macroAfter(edit) ?? { status: "saved_on_device" }) as T;
    }
  }
  try {
    if (deviceOffline() && !accountControl) throw new ConnectionError("You're offline. Reconnect to use this action.");
    const result = await authorizedFetch<T>(path, init, true);
    if (epoch !== sessionEpoch) throw new ApiError("Account changed. Try again.", 409);
    if (accountControl) setDeviceOffline(false);
    if (path === "/api/v1/auth/status") {
      const session = result as { user_id?: string; email: string };
      if (session.user_id) {
        if (offlineOwner() !== session.user_id) setOfflineOwner(session.user_id);
        await setStorageItem(OFFLINE_OWNER_KEY, session.user_id);
        await remember(session.user_id, data => { data.session = session as { user_id: string; email: string }; });
      }
    } else if (owner && path === "/api/v1/subscription/status") {
      await remember(owner, data => { data.subscription = result as PremiumStatus; data.verifiedAt = Date.now(); });
    } else if (owner && method === "GET" && cacheable(path)) {
      await remember(owner, data => {
        data.cache[path] = { data: hasTemporaryNutrition(result) ? expireNutrition(result) : result, at: Date.now() };
        if (path === "/api/v1/households" || path === "/api/v1/households/current") {
          const all = Array.isArray(result);
          const groups = (all ? result : [result]) as Household[];
          const allowed = new Map(groups.map(group => [group.id, group]));
          for (const key of Object.keys(data.cache)) {
            const id = key.match(/\/households\/([^/]+)\//)?.[1];
            if (!id) continue;
            const group = allowed.get(id);
            if ((all && !group) || (group?.grocery_access === "none" && key.includes("/grocery-lists/"))) delete data.cache[key];
          }
        }
      });
      const latest = await loadOffline(owner).catch(() => undefined);
      return overlay(path, result, latest?.edits ?? []) as T;
    }
    if (owner && method !== "GET" && path.startsWith("/api/v1/groups")) {
      await remember(owner, data => { data.cache = Object.fromEntries(Object.entries(data.cache).filter(([key]) => key.startsWith("/api/v1/macros/"))); });
    }
    if (owner && method === "PATCH" && ["/api/v1/profile/discover", "/api/v1/profile/experience", "/api/v1/profile/appearance"].includes(path)) {
      await remember(owner, data => { data.cache["/api/v1/profile"] = { data: result, at: Date.now() }; });
    }
    if (owner && method !== "GET" && path.startsWith("/api/v1/recipes")) {
      await remember(owner, data => {
        for (const key of Object.keys(data.cache)) if (key.startsWith("/api/v1/recipes")) delete data.cache[key];
      });
    }
    return result;
  } catch (error) {
    if (epoch !== sessionEpoch || init.signal?.aborted) throw error;
    if (error instanceof ConnectionError) {
      setDeviceOffline(true);
      if (owner) {
        const data = await loadOffline(owner);
        if (path === "/api/v1/auth/status" && offlineAccess(data)) return data.session as T;
        if (path === "/api/v1/subscription/status" && offlineAccess(data)) return data.subscription as T;
        if (method === "GET" && cacheable(path)) return readOffline(data, path) as T;
      }
    }
    // An explicit server denial must not fall back to previously authorized content.
    if (owner && error instanceof ApiError && [401, 402, 403].includes(error.status)) {
      await remember(owner, data => { data.subscription = undefined; });
    }
    throw error;
  }
}

async function authorizedFetch<T>(path: string, init: RequestInit, canRefresh: boolean): Promise<T> {
  const epoch = sessionEpoch;
  const token = await getToken();
  if (epoch !== sessionEpoch) throw new ApiError("Account changed. Try again.", 409);
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && shouldSetJsonContentType(init)) {
    headers.set("Content-Type", "application/json");
  }
  if (token && token !== COOKIE_SESSION) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const owner = offlineOwner();
  if (owner && path !== "/api/v1/auth/status" && !path.startsWith("/api/v1/auth/")) headers.set("X-Dinner-Account", owner);
  const response = await request(path, { ...init, headers });
  if (epoch !== sessionEpoch) throw new ApiError("Account changed. Try again.", 409);
  if (response.status === 401 && canRefresh && path !== "/api/v1/auth/refresh" && path !== "/api/v1/auth/login" && path !== "/api/v1/auth/register") {
    const refreshed = await refreshAuthTokens();
    if (refreshed) return authorizedFetch<T>(path, init, false);
  }
  if (!response.ok) {
    if (response.status === 409) emitAuthChanged();
    if (response.status === 401 && !path.startsWith("/api/v1/auth/")) await clearAuthTokens();
    throw await responseError(response);
  }
  const result = await response.json() as T;
  if (epoch !== sessionEpoch) throw new ApiError("Account changed. Try again.", 409);
  if (owner && owner === offlineOwner()) observeTutorialResponse(owner, path, init, result);
  return result;
}

async function request(path: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  init.signal?.addEventListener("abort", abort);
  if (init.signal?.aborted) abort();
  const slowAction = init.body instanceof FormData || path.includes("ingestion") || path.includes("ai-recipes") || path.includes("/nutrition/ai/");
  const timer = setTimeout(abort, slowAction ? 120000 : path.includes("/nutrition/") ? 30000 : 12000);
  try {
    const headers = new Headers(init.headers);
    if (Platform.OS === "web") {
      headers.set("X-Dinner-Web-Session", "cookie");
      const csrf = typeof document === "undefined" ? null : document.cookie.split(";").map(value => value.trim()).find(value => value.startsWith("__Host-ds_csrf=") || value.startsWith("ds_csrf="))?.split("=").slice(1).join("=");
      if (csrf) headers.set("X-CSRF-Token", decodeURIComponent(csrf));
    }
    const response = await fetch(`${API_URL}${path}`, { ...init, headers, ...(Platform.OS === "web" ? { credentials: "include" as const } : {}), signal: controller.signal });
    if (!path.includes("/nutrition/") && (response.status >= 500 || response.status === 408)) throw new ConnectionError("Unable to reach Dinner Swipe. Your saved work is still on this device.");
    return response;
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw error instanceof ConnectionError ? error : new ConnectionError("Unable to connect. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", abort);
  }
}

async function remember(id: string, update: Parameters<typeof changeOffline>[1]) {
  try { await changeOffline(id, update); }
  catch { useOfflineStatus.setState({ storageError: "Unable to save offline data on this device." }); }
}

function makeOfflineEdit(path: string, init: RequestInit, data: Awaited<ReturnType<typeof loadOffline>>): OfflineEdit | null {
  const method = init.method?.toUpperCase();
  const values = typeof init.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
  const operation_id = Crypto.randomUUID();
  if (method === "PATCH" && /^\/api\/v1\/(?:households\/[^/]+\/)?grocery-lists\/items\/[^/]+$/.test(path)
    && Object.keys(values).every(key => ["is_checked", "quantity"].includes(key))) {
    const target_id = path.split("/").pop()!;
    const household_id = path.match(/\/households\/([^/]+)\//)?.[1];
    const listPath = `${household_id ? `/api/v1/households/${household_id}` : "/api/v1"}/grocery-lists/current`;
    const list = readOffline(data, listPath) as { items: { id: string; revision?: string; display_name: string }[] };
    const item = list.items.find(row => row.id === target_id);
    if (!item?.revision) throw new Error("Reconnect to download this grocery item before editing.");
    return { operation_id, kind: "grocery_update", target_id, revision: item.revision, values, label: item.display_name, ...(household_id ? { household_id } : {}) };
  }
  if (path === "/api/v1/macros/entries" && method === "POST" && !values.weekly_plan_slot_id) {
    if (!values.meal_date) throw new Error("Choose a date for this entry.");
    readOffline(data, `/api/v1/macros/entries?start_date=${values.meal_date}&end_date=${values.meal_date}`);
    return { operation_id, kind: "macro_create", values: { calories: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null, sodium_mg: null, ...values }, label: String(values.entry_name ?? "Macro entry") };
  }
  if (/^\/api\/v1\/macros\/entries\/[^/]+$/.test(path) && (method === "PUT" || method === "DELETE")) {
    const target_id = path.split("/").pop()!;
    const row = findMacro(data, target_id);
    if (row?.calculator_id) return null;
    if (!row?.revision) throw new Error("Reconnect to download this macro entry before editing.");
    if (values.meal_date && values.meal_date !== row.meal_date) readOffline(data, `/api/v1/macros/entries?start_date=${values.meal_date}&end_date=${values.meal_date}`);
    return { operation_id, kind: method === "DELETE" ? "macro_delete" : "macro_update", target_id,
      revision: row.revision, values, before: row, label: row.entry_name ?? row.recipe_name ?? "Macro entry" };
  }
  return null;
}

async function syncGroceryInBackground(owner: string, epoch: number) {
  try {
    if (offlineOwner() !== owner || epoch !== sessionEpoch) return;
    await syncOffline();
    if (offlineOwner() !== owner || epoch !== sessionEpoch || deviceOffline()) return;
    // A new write can join a sync that is just finishing its last empty read.
    const next = (await loadOffline(owner)).edits[0];
    if (next && !next.issue && offlineOwner() === owner && epoch === sessionEpoch) await syncOffline();
  } catch {
    if (offlineOwner() === owner && epoch === sessionEpoch) useOfflineStatus.setState({ storageError: "Unable to sync saved changes on this device. Try again." });
  }
}

export async function syncOffline(): Promise<void> {
  if (syncInFlight) return syncInFlight;
  const id = offlineOwner();
  if (!id || deviceOffline()) return;
  const epoch = sessionEpoch;
  syncInFlight = (async () => {
    useOfflineStatus.setState({ syncing: true });
    try {
      for (let attempt = 0; attempt < 100 && epoch === sessionEpoch && offlineOwner() === id; attempt++) {
        const edit = (await loadOffline(id)).edits[0];
        if (!edit || edit.issue) break;
        try {
          const { operation_id, kind, target_id, revision, values, household_id } = edit;
          const response = await authorizedFetch<{ result: Record<string, unknown> }>("/api/v1/offline/sync", {
            method: "POST", body: JSON.stringify({ operation_id, kind, target_id, revision, values, ...(household_id ? { household_id } : {}) })
          }, true);
          if (epoch !== sessionEpoch) break;
          await changeOffline(id, data => {
            // Another PWA tab may already have acknowledged this operation.
            if (!data.edits.some(item => item.operation_id === edit.operation_id)) return;
            for (const [path, entry] of Object.entries(data.cache)) {
              if (/\/grocery-lists\/current$/.test(path) && edit.kind === "grocery_update" && path.match(/\/households\/([^/]+)\//)?.[1] === edit.household_id) {
                entry.data = overlay(path, entry.data, [edit]);
                const item = (entry.data as { items: Record<string, unknown>[] }).items.find(row => row.id === edit.target_id);
                if (item) Object.assign(item, response.result);
              }
              if (path.startsWith("/api/v1/macros/entries") && edit.kind.startsWith("macro_")) {
                entry.data = (overlay(path, entry.data, [edit]) as MacroConfirmation[]).map(row => row.id === response.result.id ? { ...row, ...response.result } : row);
              }
              if (edit.kind.startsWith("macro_") && /\/macros\/(summary|analytics)/.test(path)) delete data.cache[path];
            }
            data.edits = data.edits.filter(item => item.operation_id !== edit.operation_id);
            for (const next of data.edits) if (next.revision === `pending:${edit.operation_id}`) next.revision = response.result.revision as string;
          });
        } catch (error) {
          if (error instanceof ConnectionError) { setDeviceOffline(true); break; }
          if (epoch !== sessionEpoch) break;
          await changeOffline(id, data => {
            const pending = data.edits.find(item => item.operation_id === edit.operation_id);
            if (pending) pending.issue = error instanceof Error ? error.message : "Unable to sync this change.";
          });
          break;
        }
      }
    } finally { useOfflineStatus.setState({ syncing: false }); }
  })().finally(() => { syncInFlight = null; });
  return syncInFlight;
}

export async function reconnectOffline({ accountOnly = false }: { accountOnly?: boolean } = {}) {
  try {
    await request("/api/v1/health", {});
    setDeviceOffline(false);
    if (!await getToken()) return;
    await apiFetch("/api/v1/auth/status");
    if (accountOnly) return;
    await apiFetch("/api/v1/subscription/status");
    await syncOffline();
    emitAuthChanged();
  } catch (error) { if (error instanceof ConnectionError) setDeviceOffline(true); }
}

export function recheckSession() { emitAuthChanged(); }

export async function retryOfflineSync() {
  const id = offlineOwner();
  if (id) await changeOffline(id, data => { for (const edit of data.edits) edit.issue = undefined; });
  await reconnectOffline();
}

export function savedMessage(message: string) {
  return useOfflineStatus.getState().edits.length ? "Saved on this device. Waiting to sync." : message;
}

export async function warmOfflineCache() {
  const id = offlineOwner();
  if (!id || deviceOffline()) return;
  const data = await loadOffline(id).catch(() => undefined);
  if (!data) return;
  const paths = ["/api/v1/profile", "/api/v1/weekly-plans/current", "/api/v1/grocery-lists/current", "/api/v1/recipes?limit=100&offset=0", "/api/v1/recipes?collection=library&limit=100&offset=0"];
  if (data.subscription?.premium_active) {
    const start = new Date(), end = new Date();
    start.setDate(start.getDate() - 30); end.setDate(end.getDate() + 3);
    paths.push(`/api/v1/macros/entries?start_date=${start.toISOString().slice(0, 10)}&end_date=${end.toISOString().slice(0, 10)}`, "/api/v1/macros/targets");
  }
  for (const path of paths) {
    if (offlineOwner() !== id || deviceOffline()) break;
    try { await apiFetch(path); } catch { /* A failed download never erases a previously saved response. */ }
  }
}
