import { Activity, StepType, Target, WorkoutExercise } from "./types";

export const stepLabels: Record<StepType, string> = {
  warm_up: "Warm up", exercise: "Exercise", rest: "Rest", cool_down: "Cool down", other: "Other"
};
export const targetLabels: Record<Target, string> = {
  reps: "Reps", time: "Time", lap: "Lap button press", distance: "Distance",
  calories: "Calories", heart_rate: "Heart rate"
};
export const targetUnit = { distance: "m", heart_rate: "bpm", calories: "kcal" };
export type Block = { repeat?: string; steps: WorkoutExercise[] };

export function newStep(activity: Activity): WorkoutExercise {
  return activity === "Strength Training"
    ? { name: "", step_type: "exercise", target_type: "reps", reps: "10" }
    : { name: "", step_type: "exercise", target_type: "time", duration_seconds: 60 };
}

export function repeatBlock(activity: Activity): Block {
  return { repeat: "3", steps: [newStep(activity), { name: "Rest", step_type: "rest", target_type: "lap" }] };
}

export function starter(activity: Activity): Block[] {
  if (activity === "Custom") return [];
  const warmup: Block = { steps: [{ name: "Warm up", step_type: "warm_up", target_type: "lap" }] };
  if (activity === "Strength Training" || activity === "HIIT") return [warmup, repeatBlock(activity)];
  return [warmup, { steps: [{ ...newStep(activity), name: activity, duration_seconds: 1200 }] },
    { steps: [{ name: "Cool down", step_type: "cool_down", target_type: "lap" }] }];
}

// Only collapse explicit, contiguous repeat IDs. Old workouts with identical set counts are independent.
export function readBlocks(rows: WorkoutExercise[]): Block[] {
  const blocks: Block[] = [];
  rows.forEach(({ repeat_group, ...step }, i) => {
    if (!repeat_group) blocks.push({ steps: [step] });
    else {
      const { sets, ...member } = step;
      if (rows[i - 1]?.repeat_group === repeat_group) blocks[blocks.length - 1].steps.push(member);
      else blocks.push({ repeat: String(sets), steps: [member] });
    }
  });
  return blocks;
}

export function flattenBlocks(blocks: Block[]) {
  const rows = blocks.flatMap(({ repeat, steps }, index) => {
    if (repeat !== undefined && (!/^\d+$/.test(repeat) || +repeat < 1 || +repeat > 100))
      throw new Error("Use 1 to 100 sets per repeat.");
    return steps.map(step => {
      if (!step.name.trim()) throw new Error("Select or enter an exercise for each step.");
      return repeat === undefined ? step : { ...step, repeat_group: index + 1, sets: +repeat };
    });
  });
  if (rows.length > 50) throw new Error("Use up to 50 steps.");
  return rows;
}

export function summarizeStep(step: WorkoutExercise) {
  const target = step.target_type;
  return [
    step.sets && !step.repeat_group ? step.sets + " sets" : "",
    step.reps ? step.reps + " reps" : "",
    step.duration_seconds ? (step.duration_seconds % 60 ? step.duration_seconds + " sec" : step.duration_seconds / 60 + " min") : "",
    target === "lap" ? targetLabels.lap : "",
    target && target !== "reps" && target !== "time" && target !== "lap" ? step.target_value + " " + targetUnit[target] : "",
    step.weight ? step.weight + " " + step.weight_unit : ""
  ].filter(Boolean).join(" / ");
}

export function moved<T>(list: T[], index: number, offset: -1 | 1) {
  const to = index + offset;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(index, 1));
  return next;
}
