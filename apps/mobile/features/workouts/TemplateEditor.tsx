import { useState } from "react";
import { Text, View } from "react-native";
import { Button } from "@/components/Button";
import { ChoiceField } from "@/components/ChoiceField";
import { Block, flattenBlocks, newStep, readBlocks, repeatBlock, starter } from "./builder";
import { StepEditor } from "./StepEditor";
import { WorkoutBlocks } from "./WorkoutBlocks";
import { apiFetch, ConnectionError } from "@/services/api";
import { deviceOffline } from "@/services/offlineStore";
import { appendRecipeImage, RecipeImage, RecipePhotoPicker } from "@/features/recipes/RecipePhotoPicker";
import { workoutWrite } from "./api";
import { activities, Activity, WorkoutCategory, WorkoutTemplate } from "./types";
import { WorkoutField, WorkoutPhoto, WorkoutSheet, categories, useStyles } from "./ui";
import { buildWorkoutTemplate, uploadedWorkoutPhotoReference } from "./template";

export function TemplateEditor({ template, onClose, onSaved }: { template?: WorkoutTemplate; onClose: () => void; onSaved: () => void }) {
  const styles = useStyles();
  const [title, setTitle] = useState(template?.title ?? ""), [description, setDescription] = useState(template?.description ?? "");
  const [photoReference, setPhotoReference] = useState(template?.photo_reference ?? null), [photoPreview, setPhotoPreview] = useState(template?.photo_url ?? null), [uploading, setUploading] = useState(false);
  const [category, setCategory] = useState<WorkoutCategory>(template?.category ?? "full_body");
  const [activity, setActivity] = useState<Activity | null>(template ? template.activity_type ?? "Custom" : null);
  const [blocks, setBlocks] = useState<Block[]>(() => readBlocks(template?.exercises ?? []));
  const [editing, setEditing] = useState<{ block: number; step: number } | null>(null);
  const count = blocks.reduce((n, block) => n + block.steps.length, 0);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  function selectActivity(value: Activity) {
    setActivity(value);
    setCategory(["Run", "Bike", "Cardio", "Rucking", "Pool Swim", "HIIT", "Multisport"].includes(value) ? "cardio" : "full_body");
    setTitle(value === "Custom" ? "" : value + " workout");
    setBlocks(starter(value));
  }
  async function uploadPhoto(image: RecipeImage) {
    if (deviceOffline()) throw new ConnectionError("Reconnect to upload a workout photo.");
    setUploading(true);
    try {
      const form = new FormData(); appendRecipeImage(form, "file", image);
      const result = await apiFetch<{ photo_url: string; photo_reference?: string }>("/api/v1/recipes/photo-upload", { method: "POST", body: form });
      setPhotoReference(uploadedWorkoutPhotoReference(result.photo_reference ?? result.photo_url));
      setPhotoPreview(result.photo_url);
      setError("");
    } finally { setUploading(false); }
  }
  async function save() {
    setError(""); setBusy(true);
    try {
      await workoutWrite(template ? `templates/${encodeURIComponent(template.id)}` : "templates", template ? "PUT" : "POST", {
        ...buildWorkoutTemplate(title, category, description, [], photoReference),
        activity_type: activity, exercises: flattenBlocks(blocks)
      });
      onSaved(); onClose();
    } catch (error) { setError(error instanceof Error ? error.message : "Workout could not be saved."); }
    finally { setBusy(false); }
  }
  if (!activity) return <WorkoutSheet title="Workout type" onClose={onClose}>
    <View style={styles.row}>{activities.map(value => <View key={value} style={{ flexBasis: 135, flexGrow: 1 }}>
      <Button label={value} onPress={() => selectActivity(value)} />
    </View>)}</View>
  </WorkoutSheet>;
  if (editing) {
    const { block: i, step: j } = editing;
    const block = blocks[i];
    return <StepEditor step={block?.steps[j] ?? newStep(activity)} grouped={block?.repeat !== undefined}
      onClose={() => setEditing(null)} onSave={step => {
        const next = [...blocks], steps = [...(block?.steps ?? [])];
        steps[j] = step;
        next[i] = { ...block, steps };
        setBlocks(next); setEditing(null); setError("");
      }} />;
  }
  return <WorkoutSheet title={template ? "Edit workout" : "New workout"} onClose={onClose} busy={busy || uploading}>
    <WorkoutField label="Workout title" value={title} onChangeText={setTitle} maxLength={160} editable={!busy} />
    <View style={[styles.row, { alignItems: "flex-start" }]}>
      <View style={{ flexGrow: 1, flexBasis: 152 }}><ChoiceField label="Activity" options={activities.map(value => ({ label: value, value }))} value={activity} onChange={setActivity} disabled={busy} /></View>
      <View style={{ flexGrow: 1, flexBasis: 125 }}><ChoiceField label="Focus" options={categories} value={category} onChange={setCategory} disabled={busy} /></View>
    </View>
    <WorkoutBlocks blocks={blocks} onChange={setBlocks} count={count} disabled={busy} onEdit={(block, step) => setEditing({ block, step })} />
    <View style={styles.row}>
      <Button label="Add step" icon="add" disabled={busy || count >= 50} onPress={() => setEditing({ block: blocks.length, step: 0 })} />
      <Button label="Add sets" icon="repeat" disabled={busy || count >= 49} onPress={() => setBlocks([...blocks, repeatBlock(activity)])} />
    </View>
    <WorkoutField label="Workout notes" value={description} onChangeText={setDescription} multiline maxLength={4000} editable={!busy} />
    {photoReference ? <WorkoutPhoto template={{ id: template?.id ?? "draft", title, category, owner_id: template?.owner_id ?? "", exercises: [], photo_url: photoPreview }} height={160} /> : null}
    <Text style={styles.label}>Workout photo</Text>
    <RecipePhotoPicker onSelect={uploadPhoto} disabled={busy || uploading} />
    {photoReference ? <Button label="Remove photo" icon="trash-outline" disabled={busy || uploading} onPress={() => { setPhotoReference(null); setPhotoPreview(null); }} /> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <Button label={busy ? "Saving..." : "Save workout"} icon="save-outline" variant="primary" disabled={busy || uploading} onPress={() => { void save(); }} />
  </WorkoutSheet>;
}
