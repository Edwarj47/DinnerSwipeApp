import { useMemo, useRef, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { Button } from "@/components/Button";
import { ChoiceField } from "@/components/ChoiceField";
import { SearchField } from "@/components/SearchField";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useWorkoutMode } from "@/services/workoutMode";
import { stepLabels, targetLabels, targetUnit } from "./builder";
import { equipment, exerciseMatches, muscles } from "./exerciseCatalog";
import { StepType, Target, WorkoutExercise } from "./types";
import { useStyles, WorkoutField, WorkoutSheet } from "./ui";

function choices<T extends string>(labels: Record<T, string>) {
  return (Object.keys(labels) as T[]).map(value => ({ value, label: labels[value] }));
}
function filters(all: string, values: string[]) {
  return [{ label: all, value: "" }, ...values.map(value => ({ value, label: value }))];
}

function ExerciseSearch({ onSelect, onClose }: { onSelect: (name: string) => void; onClose: () => void }) {
  const styles = useStyles();
  const [query, setQuery] = useState(""), [muscle, setMuscle] = useState(""), [gear, setGear] = useState("");
  const results = useMemo(() => exerciseMatches(query, muscle, gear), [query, muscle, gear]);
  const list = useRef<FlatList<(typeof results)[number]>>(null);
  const resetScroll = () => list.current?.scrollToOffset({ offset: 0, animated: false });
  const custom = query.trim();
  const showCustom = custom && !results.some(row => row.name.toLowerCase() === custom.toLowerCase());
  return <WorkoutSheet title="Choose exercise" list onClose={onClose}>
    <SearchField accessibilityLabel="Search exercises" placeholder="Search exercises" value={query}
      onChangeText={value => { setQuery(value); resetScroll(); }} maxLength={160} />
    <FlatList ref={list} data={results} keyExtractor={item => item.key} initialNumToRender={12} windowSize={5}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: 24 }}
      ListHeaderComponent={<View style={{ gap: 12, paddingBottom: 6 }}>
        <View style={[styles.row, { alignItems: "flex-start" }]}>
          <View style={{ flexGrow: 1, flexBasis: 135 }}><ChoiceField label="Muscle group" value={muscle}
            options={filters("All muscles", muscles)} onChange={value => { setMuscle(value); resetScroll(); }} /></View>
          <View style={{ flexGrow: 1, flexBasis: 135 }}><ChoiceField label="Equipment" value={gear}
            options={filters("All equipment", equipment)} onChange={value => { setGear(value); resetScroll(); }} /></View>
        </View>
        <Text accessibilityLiveRegion="polite" style={styles.eyebrow}>
          {results.length === 1 ? "1 exercise" : results.length + " exercises"}
        </Text>
      </View>}
      ListEmptyComponent={<Text style={styles.muted}>No exercises match these filters.</Text>}
      renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={item.name}
        style={[styles.section, { gap: 2, paddingVertical: 10 }]} onPress={() => onSelect(item.name)}>
        <Text style={styles.title}>{item.name}</Text>
        <Text style={styles.muted}>{[item.muscles.join(", "), item.equipment.join(", ")].filter(Boolean).join(" / ")}</Text>
      </Pressable>} />
    {showCustom ? <Button label={custom.length > 32 ? "Use custom exercise" : 'Use "' + custom + '"'} icon="add" onPress={() => onSelect(custom)} /> : null}
  </WorkoutSheet>;
}

export function StepEditor({ step, grouped, onSave, onClose }: {
  step: WorkoutExercise; grouped: boolean; onSave: (step: WorkoutExercise) => void; onClose: () => void;
}) {
  const styles = useStyles();
  const preferred = useWorkoutMode(state => state.weight_unit);
  const [search, setSearch] = useState(false);
  const [kind, setKind] = useState<StepType>(step.step_type ?? "exercise");
  const [name, setName] = useState(step.name);
  const [target, setTarget] = useState<Target>(step.target_type ?? (step.reps ? "reps" : step.duration_seconds ? "time" : "lap"));
  const [reps, setReps] = useState(step.reps ?? "");
  const [seconds, setSeconds] = useState(String(step.duration_seconds ?? ""));
  const [goal, setGoal] = useState(String(step.target_value ?? ""));
  const [sets, setSets] = useState(String(step.sets ?? ""));
  const [weight, setWeight] = useState(String(step.weight ?? ""));
  const [unit, setUnit] = useState(step.weight_unit ?? preferred);
  const [notes, setNotes] = useState(step.notes ?? "");
  const [error, setError] = useState("");
  const legacyDuration = !step.target_type && !!step.duration_seconds && !!step.reps && target === "reps";
  const timed = target === "time" || legacyDuration;
  const numeric = target === "distance" || target === "heart_rate" || target === "calories";
  function save() {
    const valid = (value: string, max: number) => /^\d+$/.test(value) && +value >= 1 && +value <= max;
    if (!name.trim()) return setError("Choose an exercise or enter a name.");
    if (sets && !valid(sets, 100)) return setError("Enter 1 to 100 sets.");
    if (target === "reps" && !reps.trim()) return setError("Enter the number of repetitions.");
    if (timed && !valid(seconds, 86400)) return setError("Enter a duration in seconds.");
    if (numeric && !valid(goal, target === "heart_rate" ? 300 : 1000000)) return setError("Check the target value.");
    if (weight && (!/^\d*\.?\d+$/.test(weight) || +weight <= 0 || +weight > 10000)) return setError("Check the weight.");
    onSave({
      name: name.trim(), step_type: kind, target_type: legacyDuration ? undefined : target,
      ...(target === "reps" ? { reps: reps.trim() } : {}),
      ...(timed ? { duration_seconds: +seconds } : {}),
      ...(numeric ? { target_value: +goal } : {}),
      ...(weight && kind !== "rest" ? { weight: +weight, weight_unit: unit } : {}),
      ...(sets && !grouped ? { sets: +sets } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {})
    });
  }
  if (search) return <ExerciseSearch onSelect={value => { setName(value); setSearch(false); }} onClose={() => setSearch(false)} />;
  return <WorkoutSheet title="Edit step" onClose={onClose}>
    <ChoiceField label="Step type" options={choices(stepLabels)} value={kind} onChange={value => {
      if (!name || name === stepLabels[kind] || value === "rest") setName(value === "exercise" ? "" : stepLabels[value]);
      if (value === "rest") setTarget("lap");
      setKind(value);
    }} />
    <WorkoutField label={kind === "exercise" ? "Exercise name" : "Step name"} value={name} onChangeText={setName} maxLength={160} />
    {kind !== "rest" ? <Button label="Choose exercise" icon="search" onPress={() => setSearch(true)} /> : null}
    <ChoiceField label="Target" options={choices(targetLabels)} value={target} onChange={value => { if (target !== value) setGoal(""); setTarget(value); }} />
    {target === "reps" ? <WorkoutField label="Repetitions" value={reps} onChangeText={setReps} maxLength={80} /> : null}
    {timed ? <WorkoutField label="Duration (seconds)" value={seconds} onChangeText={setSeconds} keyboardType="number-pad" /> : null}
    {numeric ? <WorkoutField label={targetLabels[target] + " (" + targetUnit[target] + ")"} value={goal} onChangeText={setGoal} keyboardType="number-pad" /> : null}
    {!grouped && kind === "exercise" ? <WorkoutField label="Sets (optional)" value={sets} onChangeText={setSets} keyboardType="number-pad" /> : null}
    {kind !== "rest" ? <View style={styles.row}>
      <View style={styles.copy}><WorkoutField label="Weight (optional)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" /></View>
      <View style={{ width: 125, alignSelf: "flex-end" }}><SegmentedControl accessibilityLabel="Weight unit" value={unit} onChange={setUnit} options={[{ label: "lb", value: "lb" }, { label: "kg", value: "kg" }]} /></View>
    </View> : null}
    <WorkoutField label="Step notes" value={notes} onChangeText={setNotes} multiline maxLength={200} />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <Button label="Done" icon="checkmark" variant="primary" onPress={save} />
  </WorkoutSheet>;
}
