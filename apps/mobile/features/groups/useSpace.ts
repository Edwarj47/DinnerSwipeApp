import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/services/api";
import { canPlan } from "./groupAccess";
import { Household } from "@/services/types";

export function useWorkoutSpace() {
  return useSpace(true, true);
}

export function useSpace(enabled = true, workouts = false) {
  const query = useQuery<Household | Household[]>({
    queryKey: [workouts ? "households" : "household"],
    queryFn: () => apiFetch<Household | Household[]>(workouts ? "/api/v1/households" : "/api/v1/households/current"),
    refetchInterval: 30_000, staleTime: 30_000, enabled
  });
  const group = Array.isArray(query.data)
    ? query.data.find(g => g.is_workout_current && g.sharing_scope !== "nutrition") ?? query.data.find(g => g.is_personal)
    : query.data;
  const groupId = group?.id && !group.is_personal ? group.id : undefined;
  return {
    ...query, data: group, group, groupId, key: groupId ?? "personal", canManage: !query.isLoading && !query.isError && (!groupId || Boolean(group && canPlan(group, workouts))),
    groceryAccess: !groupId || group?.current_user_role === "owner" ? "edit" : group?.grocery_access ?? "none",
    path: (path: string) => groupId && /^\/api\/v1\/(weekly-plans|grocery-lists)(\/|$)/.test(path) ? path.replace("/api/v1/", `/api/v1/households/${groupId}/`) : path,
    queryKey: (name: string) => groupId ? [name, groupId] : [name]
  };
}
