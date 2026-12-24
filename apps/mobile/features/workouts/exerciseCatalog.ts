import catalog from "./exercises.json";

// Keep existing Dinner Swipe choices and their filters, including activities
// outside the strength catalog (e.g. Pilates and swimming).
const groups: [string, string, string[]][] = [
  ["Chest", "Barbell", ["Barbell Bench Press", "Incline Barbell Bench Press", "Decline Bench Press"]],
  ["Legs", "Barbell", ["Barbell Back Squat", "Front Squat", "Barbell Deadlift", "Romanian Deadlift", "Barbell Hip Thrust"]],
  ["Back", "Barbell", ["Barbell Row", "Pendlay Row", "Barbell Shrug"]],
  ["Shoulders", "Barbell", ["Barbell Overhead Press", "Push Press", "Upright Row"]],
  ["Arms", "Dumbbells", ["Dumbbell Biceps Curl", "Hammer Curl", "Triceps Kickback", "Overhead Triceps Extension"]],
  ["Chest", "Bodyweight", ["Push-up", "Incline Push-up", "Diamond Push-up", "Chest Dip"]],
  ["Legs", "Dumbbells", ["Dumbbell Lunge", "Goblet Squat", "Dumbbell Step-up", "Dumbbell Deadlift", "Bulgarian Split Squat"]],
  ["Chest", "Dumbbells", ["Dumbbell Bench Press", "Dumbbell Fly", "Incline Dumbbell Press"]],
  ["Back", "Dumbbells", ["One-arm Dumbbell Row", "Renegade Row", "Dumbbell Pullover"]],
  ["Shoulders", "Dumbbells", ["Dumbbell Shoulder Press", "Arnold Press", "Lateral Raise", "Front Raise", "Reverse Fly"]],
  ["Back", "Bodyweight", ["Pull-up", "Chin-up", "Inverted Row", "Superman"]],
  ["Legs", "Bodyweight", ["Bodyweight Squat", "Walking Lunge", "Reverse Lunge", "Glute Bridge", "Calf Raise", "Wall Sit", "Jump Squat", "Hip Flexor Stretch", "Hamstring Stretch"]],
  ["Core", "Bodyweight", ["Plank", "Side Plank", "Dead Bug", "Sit-up", "Crunch", "Bicycle Crunch", "Leg Raise", "Russian Twist", "Bird Dog", "Hollow Hold", "Pilates Hundred"]],
  ["Full body", "Bodyweight", ["Jumping Jacks", "Burpees", "Mountain Climbers", "High Knees", "Downward Dog", "Sun Salutation", "Child's Pose", "Cat-Cow", "Walking", "Running", "Swimming"]],
  ["Full body", "Kettlebell", ["Kettlebell Swing", "Turkish Get-up", "Kettlebell Clean", "Kettlebell Snatch"]],
  ["Legs", "Machine", ["Leg Press", "Leg Extension", "Leg Curl", "Hack Squat", "Hip Abduction"]],
  ["Back", "Machine", ["Lat Pulldown", "Seated Cable Row", "Face Pull"]],
  ["Chest", "Machine", ["Chest Press", "Cable Fly"]],
  ["Arms", "Machine", ["Cable Curl", "Triceps Pushdown"]],
  ["Full body", "Machine", ["Rowing", "Stationary Bike", "Elliptical", "Treadmill Run", "Stair Climber"]],
  ["Legs", "Resistance band", ["Lateral Band Walk", "Banded Squat", "Banded Glute Bridge"]],
  ["Back", "Resistance band", ["Band Pull-Apart", "Resistance Band Row"]]
];

const clean = (value: string) => value.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
const areas: Record<string, string[]> = {
  Arms: ["Biceps", "Triceps", "Forearm"],
  Back: ["Lats", "Traps", "Lower back"],
  Core: ["Abs", "Obliques"],
  Legs: ["Quads", "Glutes", "Hips", "Hamstrings", "Calves", "Abductors", "Adductors"]
};
const featured = ["Barbell Bench Press", "Barbell Back Squat", "Barbell Deadlift", "Barbell Row",
  "Barbell Overhead Press", "Dumbbell Biceps Curl", "Push-up", "Dumbbell Lunge"];
const rows = new Map(catalog.map(row => [clean(row.name), row]));
for (const [muscle, gear, names] of groups) {
  for (const name of names) {
    const key = clean(name);
    const row = rows.get(key);
    rows.set(key, {
      name: row?.name ?? name,
      muscles: Array.from(new Set([muscle, ...(row?.muscles ?? [])])),
      equipment: Array.from(new Set([gear, ...(row?.equipment ?? [])]))
    });
  }
}

const exercises = Array.from(rows, ([key, row]) => ({
  ...row, key,
  rank: featured.includes(row.name) ? featured.indexOf(row.name) : featured.length
})).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "en"));
export const muscles = Array.from(new Set(exercises.flatMap(row => row.muscles))).sort();
export const equipment = Array.from(new Set(exercises.flatMap(row => row.equipment))).sort();

export function exerciseMatches(query: string, muscle: string, gear: string) {
  const words = query.split(/\s+/).map(clean).filter(Boolean);
  const exact = words.join("");
  const results = exercises.filter(row =>
    (!muscle || row.muscles.some(m => m === muscle || areas[muscle]?.includes(m))) &&
    (!gear || row.equipment.includes(gear)) &&
    words.every(word => row.key.includes(word)));
  // Keep an exact match visible even when it is far down the alphabet.
  const index = exact ? results.findIndex(row => row.key === exact) : -1;
  if (index > 0) results.unshift(...results.splice(index, 1));
  return results;
}
