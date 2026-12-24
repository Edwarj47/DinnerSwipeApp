import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";

import { Button } from "@/components/Button";
import { ChoiceField } from "@/components/ChoiceField";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useThemeColors } from "@/components/theme";
import { apiFetch } from "@/services/api";
import { GroceryAccess, GroupPermissions, Household } from "@/services/types";

const levels: { value: GroceryAccess; label: string }[] = [
  { value: "none", label: "Off" }, { value: "view", label: "View" }, { value: "edit", label: "Edit" }
];

export function GroupRoles({ group }: { group: Household }) {
  const colors = useThemeColors();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const owner = group.current_user_role === "owner";
  const rules = group.permissions;
  const meals = group.sharing_scope !== "workouts";
  const change = useMutation({
    mutationFn: ({ path, values }: { path: string; values: Partial<GroupPermissions> | { role: string } }) =>
      apiFetch<Household>(`/api/v1/households/${group.id}/${path}`, { method: "PATCH", body: JSON.stringify(values) }),
    onSuccess: async result => {
      client.setQueryData(["household"], (previous?: Household) => previous?.id === result.id ? result : previous);
      client.setQueryData(["households"], (previous?: Household[]) => previous?.map(item => item.id === result.id ? result : item));
      await Promise.all(["household", "households"].map(key => client.invalidateQueries({ queryKey: [key] })));
    }
  });
  if (!rules || !(owner || (group.current_user_role === "admin" && rules.admin_manage_members))) return null;
  const update = (values: Partial<GroupPermissions>) => change.mutate({ path: "permissions", values });
  const memberLevels = owner ? levels : levels.slice(0, levels.findIndex(level => level.value === rules.admin_grocery) + 1);
  const label = [styles.label, { color: colors.ink }];
  function toggle(field: "admin_manage_members" | "admin_workouts" | "admin_planning" | "member_share_recipes" | "member_share_workouts", name: string) {
    return <View style={styles.row}>
      <Text style={[label, styles.flex]}>{name}</Text>
      <Switch accessibilityLabel={name} value={rules?.[field]} disabled={change.isPending} onValueChange={value => update({ [field]: value })} />
    </View>;
  }
  return <View style={styles.stack}>
    <Button label="Roles & access" icon="people-outline" onPress={() => setOpen(!open)} />
    {open ? <>
      {owner ? <>
        <Text style={[styles.heading, { color: colors.ink }]}>Group roles</Text>
        {group.members.map(person => person.role === "owner" ?
          <Text key={person.id} style={{ color: colors.muted }}>Owner: {person.email}</Text> :
          <ChoiceField key={person.id} label={person.email} value={person.role}
            options={[{ label: "Member", value: "member" }, { label: "Admin", value: "admin" }]}
            disabled={change.isPending} onChange={role => change.mutate({ path: "members/" + person.id, values: { role } })} />)}
        <Text style={[styles.heading, { color: colors.ink }]}>Admins</Text>
        {meals ? <>
          <Text style={label}>Groceries & pantry</Text>
          <SegmentedControl accessibilityLabel="Admin groceries" options={levels} value={rules.admin_grocery} disabled={change.isPending} onChange={admin_grocery => update({ admin_grocery })} />
          {toggle("admin_planning", "Manage meal plans & Discover")}
        </> : null}
        {toggle("admin_manage_members", "Manage member permissions")}
        {group.sharing_scope !== "nutrition" ? toggle("admin_workouts", "Manage workout plans & Discover") : null}
      </> : null}
      <Text style={[styles.heading, { color: colors.ink }]}>Members</Text>
      <Text style={{ color: colors.muted }}>{meals ? "Members can swipe, propose meals and vote." : "Members can swipe and propose workouts."}</Text>
      {meals ? <>
        <Text style={label}>Groceries & pantry</Text>
        {!memberLevels.some(level => level.value === rules.member_grocery) ? (
          <Text style={{ color: colors.muted }}>Current access: {levels.find(level => level.value === rules.member_grocery)?.label} (set by owner)</Text>
        ) : null}
        <SegmentedControl accessibilityLabel="Member groceries" options={memberLevels}
          value={rules.member_grocery} disabled={change.isPending} onChange={member_grocery => update({ member_grocery })} />
        {toggle("member_share_recipes", "Share recipes with the group")}
      </> : null}
      {group.sharing_scope !== "nutrition" ? toggle("member_share_workouts", "Share workouts with the group") : null}
      {change.error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{change.error.message}</Text> : null}
    </> : null}
  </View>;
}

const styles = StyleSheet.create({
  stack: { gap: 10 }, row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  flex: { flex: 1 }, heading: { fontWeight: "800", fontSize: 17, marginTop: 4 }, label: { fontWeight: "600", fontSize: 15 }
});
