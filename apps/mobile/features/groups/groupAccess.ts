import { QueryClient } from "@tanstack/react-query";

import { Household } from "@/services/types";

export function canPlan(group: Household, workouts = false) {
  return group.current_user_role === "owner" || (group.current_user_role === "admin" &&
    Boolean(workouts ? group.permissions?.admin_workouts : group.permissions?.admin_planning));
}

export function canShareRecipes(group: Household) {
  return group.current_user_role === "owner" || group.current_user_role === "admin" ||
    Boolean(group.permissions?.member_share_recipes);
}

export function inviteCode(value: string) {
  const clean = value.trim();
  if (/^[a-z0-9]{8}$/i.test(clean)) return clean.toUpperCase();
  try {
    const url = new URL(clean);
    if (!(url.protocol === "https:" && url.hostname === "dinner.dcss.dev") && url.protocol !== "dinnerswipe:") return "";
    const code = url.searchParams.get("code") ?? "";
    return /^[a-z0-9]{8}$/i.test(code) ? code.toUpperCase() : "";
  } catch { return ""; }
}

export async function applyGroupChange(client: QueryClient, group: Household, workouts = false) {
  if (workouts || group.sharing_scope === "workouts") {
    await client.invalidateQueries({ queryKey: ["households"] });
    return;
  }
  const keys = ["household", "households", "vote-options", "votes", "recipes", "profile", "group-recipe-options", "weekly-plan", "grocery", "pantry", "group-library", "group-proposals", "group-planning-settings", "group-reminders"];
  await Promise.all(keys.map(key => client.cancelQueries({ queryKey: [key] })));
  client.setQueryData(["household"], group);
  await Promise.all(keys.map(key => client.invalidateQueries({ queryKey: [key] })));
}
