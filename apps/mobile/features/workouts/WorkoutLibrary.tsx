import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { ChoiceField } from "@/components/ChoiceField";
import { Button } from "@/components/Button";
import { useTransientMessage } from "@/components/useTransientMessage";
import { SearchField } from "@/components/SearchField";
import { chooseWorkout, getWorkoutTemplates, workoutKey } from "./api";
import { CategoryFilters } from "./CategoryFilters";
import { PerformanceForm } from "./PerformanceForm";
import { TemplateEditor } from "./TemplateEditor";
import { WorkoutDetail } from "./WorkoutDetail";
import { WorkoutGroupPanel } from "./WorkoutGroupPanel";
import { useWorkoutSpace } from "@/features/groups/useSpace";
import { useWorkoutOwner } from "./WorkoutRuntime";
import { activities, WorkoutCategory, WorkoutTemplate } from "./types";
import { WorkoutPhoto, WorkoutQueryState, categories, categoryLabel, useStyles } from "./ui";

export function WorkoutLibrary() {
  const styles = useStyles();
  const owner = useWorkoutOwner(), space = useWorkoutSpace(), client = useQueryClient();
  const [filters, showFilters] = useState(false);
  const [activity, setActivity] = useState("");
  const [search, setSearch] = useState(""), [selected, setSelected] = useState<WorkoutCategory[]>(categories.map(item => item.value));
  const [editor, setEditor] = useState<WorkoutTemplate | "new" | null>(null), [detail, setDetail] = useState<WorkoutTemplate | null>(null), [performance, setPerformance] = useState<WorkoutTemplate | null>(null), [message, setMessage] = useTransientMessage();
  const templates = useQuery<{ items: WorkoutTemplate[]; total: number }>({ queryKey: workoutKey(owner, "templates", "personal", "library"), queryFn: () => getWorkoutTemplates(), enabled: Boolean(owner), retry: false });
  const plan = useMutation({ mutationFn: (template: WorkoutTemplate) => chooseWorkout(template.id), onSuccess: () => { setDetail(null); setMessage("Workout added to your personal week."); void client.invalidateQueries({ queryKey: workoutKey(owner, "plan", "personal") }); } });
  const rows: WorkoutTemplate[] = templates.data?.items.filter((item: WorkoutTemplate) => item.owner_id === owner && selected.includes(item.category) && (!activity || (item.activity_type ?? "Custom") === activity) && item.title.toLowerCase().includes(search.toLowerCase())) ?? [];
  const refresh = () => { void client.invalidateQueries({ queryKey: ["workouts", owner, "templates"] }); };
  return <View style={{ gap: 12 }}>
    <View style={styles.row}><Text style={[styles.title, styles.copy]}>My Workouts</Text><Button label="New workout" icon="add" variant="primary" onPress={() => setEditor("new")} /></View>
    {templates.data?.items.length ? <>
      <View style={styles.row}>
        <View style={styles.copy}><SearchField value={search} onChangeText={setSearch} placeholder="Search workouts" accessibilityLabel="Search workouts" /></View>
        <Button label="" accessibilityLabel="Filter workouts" icon="options-outline" variant={filters || activity || selected.length !== categories.length ? "primary" : "secondary"} onPress={() => showFilters(!filters)} />
      </View>
      {filters ? <>
        <ChoiceField label="Activity" value={activity} onChange={setActivity}
          options={[{ label: "All activities", value: "" }, ...activities.map(value => ({ label: value, value }))]} />
        <CategoryFilters selected={selected} onChange={setSelected} />
      </> : null}
    </> : null}
    {message ? <Text accessibilityLiveRegion="polite" style={styles.eyebrow}>{message}</Text> : null}
    {plan.error ? <Text accessibilityRole="alert" style={styles.error}>{plan.error.message}</Text> : null}
    <WorkoutQueryState loading={templates.isLoading} error={templates.error} retry={() => { void templates.refetch(); }} />
    {rows.map(item => <View key={item.id} style={styles.item}>{item.photo_reference ? <WorkoutPhoto template={item} height={140} /> : null}<View style={styles.body}><View style={styles.row}><Text style={[styles.title, styles.copy]}>{item.title}</Text><Button label="" icon="create-outline" accessibilityLabel={`Edit ${item.title}`} onPress={() => setEditor(item)} /><Button label="" icon="information-circle-outline" accessibilityLabel={`View ${item.title}`} onPress={() => setDetail(item)} /></View><Text style={styles.muted}>{item.activity_type ?? categoryLabel(item.category)} / {item.exercises.length} steps</Text><Button label="Log performance" icon="barbell-outline" onPress={() => setPerformance(item)} /></View></View>)}
    {!rows.length && !templates.isLoading && !templates.isError ? <Text style={styles.muted}>{templates.data?.items.length ? "No matching workouts" : "No personal workouts"}</Text> : null}
    {space.groupId ? <WorkoutGroupPanel memberSharing={space.group?.permissions?.member_share_workouts} canManage={space.canManage} groupId={space.groupId} role={space.group?.current_user_role} /> : null}
    {editor ? <TemplateEditor template={editor === "new" ? undefined : editor} onClose={() => setEditor(null)} onSaved={() => { setMessage("Workout saved."); refresh(); }} /> : null}
    {detail ? <WorkoutDetail template={detail} onClose={() => setDetail(null)} busy={plan.isPending} onPlan={() => plan.mutate(detail)} onLog={() => { setPerformance(detail); setDetail(null); }} /> : null}
    {performance ? <PerformanceForm template={performance} onClose={() => setPerformance(null)} onSaved={() => { setMessage("Personal session saved."); void client.invalidateQueries({ queryKey: workoutKey(owner, "logs") }); void client.invalidateQueries({ queryKey: workoutKey(owner, "progress") }); }} /> : null}
  </View>;
}
