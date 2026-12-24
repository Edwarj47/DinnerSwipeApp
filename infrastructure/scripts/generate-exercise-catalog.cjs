// Offline conversion only. Input snapshots, in argument order:
// https://connect.garmin.com/web-data/exercises/Exercises.json
// https://connect.garmin.com/web-translations/exercise_types/exercise_types_en.properties
// node infrastructure/scripts/generate-exercise-catalog.cjs Exercises.json exercise_types_en.properties
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const { categories } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const labels = new Map();
for (const line of fs.readFileSync(process.argv[3], "utf8").split(/\r?\n/)) {
  const i = line.indexOf("=");
  if (i > 0) labels.set(line.slice(0, i), line.slice(i + 1).trim());
}

// These movements have identifiers but no corresponding English label in this snapshot.
const fallback = {
  CARDIO_CROSS_COUNTRY_SKI_MACHINE: "Cross-country Ski Machine",
  SLED_PULL: "Sled Pull",
  TOTAL_BODY_BURPEE_BROAD_JUMP: "Burpee Broad Jump",
};

// Equipment is a Dinner Swipe filter, not a field in the source. A movement
// can use more than one piece of equipment (e.g. dumbbells on a Swiss ball).
const gear = [
  ["Barbell", /barbell|ez.bar|landmine|trap.bar|^zercher|^olympic lift$|^rack pull$|^power (clean|snatch)|^clean and (jerk|press)|^sumo deadlift|^military press$|^split jerk$|^strict press$/],
  ["Dumbbells", /dumbbell|^hammer curl|^decline hammer curl|arnold press|^renegade row$|zottman|^lateral raise$|farmer.s (walk|carry)/],
  ["Resistance band", /\bband(s|ed)?\b/],
  ["Kettlebell", /kettlebell|turkish get-up|^american swing$|goblet squat/],
  ["Machine", /machine|cable|pull-?down|press-down|^face pull|leg press|treadmill|stationary bike|air bike|assault bike|elliptical|stair stepper|smith|indoor bike|run indoor/],
  ["Cable", /cable|pull-?down|press-down|^face pull/],
  ["Medicine ball", /medicine ball|wall ball/],
  ["Stability ball", /swiss ball|stability ball/],
  ["Balance trainer", /bosu|balance trainer/],
  ["Box", /\bbox\b/],
  ["Bench", /\bbench\b/],
  ["Pull-up bar", /pull-up|chin-up|\bhanging\b/],
  ["Suspension trainer", /suspension|suspended|trx/],
  ["Battle rope", /battle rope/],
  ["Jump rope", /jump rope|jumping rope/],
  ["Sandbag", /sandbag/],
  ["Sled", /\bsled\b/],
  ["Sledgehammer", /sledge ?hammer/],
  ["Tire", /\btire\b/],
  ["Rings", /\brings?\b/],
  ["Foam roller", /foam roller/],
  ["Ladder", /\bladder\b/],
  ["Weight plate", /weight plate|\bplate\b/],
  ["Bicycle", /^bike( outdoor)?$/],
  ["Rucksack", /\bruck\b/],
  ["Weights", /\bweighted\b/],
];
const rows = [];
const names = new Set();
function add(name, exercise) {
  assert(name && name.length <= 160 && !/[\x00-\x1f<>\\]/.test(name), "Invalid exercise name: " + name);
  const id = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  assert(!names.has(id), "Duplicate exercise: " + name);
  names.add(id);
  const lower = name.toLowerCase();
  const equipment = gear.filter(([, re]) => re.test(lower)).map(([label]) => label);
  const unweighted = /stretch|push-up|squat jump|plank|walkout|warm-up|crunch|sit-up|burpee|jumping jack|^run$|^walk$|^jog$|^sprint$|^air squat$|^jump squat$/;
  if (exercise.isBodyWeight || (!equipment.length && !exercise.counterpart && unweighted.test(lower))) {
    equipment.unshift("Bodyweight");
  }
  const muscles = (exercise.primaryMuscles ?? []).map(m => m.toLowerCase().replaceAll("_", " ").replace(/^./, c => c.toUpperCase()));
  if (!muscles.length && !equipment.length) muscles.push("Full body");
  rows.push({ name, muscles, equipment });
}

for (const [category, group] of Object.entries(categories)) {
  // A standalone category is selectable unless it already has its own named row.
  if (!Object.hasOwn(group.exercises, category)) add(labels.get("category_type_" + category), group);
  for (const [key, exercise] of Object.entries(group.exercises)) {
    // Category-qualified labels distinguish e.g. regular and suspension push-ups.
    const full = category + "_" + key;
    const name = labels.get(full) ?? labels.get("exercise_type_" + full) ?? fallback[full] ?? labels.get("exercise_type_" + key);
    assert(name, "Missing English name for " + full);
    add(name, exercise);
  }
}
rows.sort((a, b) => a.name.localeCompare(b.name, "en"));
assert.equal(rows.length, 1553, "Review new catalog size before replacing the snapshot");
const output = path.resolve(__dirname, "../../apps/mobile/features/workouts/exercises.json");
fs.writeFileSync(output, "[\n" + rows.map(row => "  " + JSON.stringify(row)).join(",\n") + "\n]\n");
console.log("Generated " + rows.length + " distinct exercise choices.");
