import { Text, View } from "react-native";
import { Button } from "@/components/Button";
import { PhotoCredit } from "@/components/PhotoCredit";
import { readBlocks, summarizeStep } from "./builder";
import { WorkoutTemplate } from "./types";
import { WorkoutPhoto, WorkoutSheet, categoryLabel, useStyles } from "./ui";

export function WorkoutDetail({ template, onClose, onPlan, onLog, proposing = false, busy = false }: { template: WorkoutTemplate; onClose: () => void; onPlan?: () => void; onLog?: () => void; proposing?: boolean; busy?: boolean }) {
  const styles = useStyles();
  return <WorkoutSheet title={template.title} onClose={onClose} busy={busy}>
    {template.photo_reference ? <WorkoutPhoto template={template} /> : null}
    <PhotoCredit credit={template.photo_credit} />
    <Text style={styles.eyebrow}>{template.activity_type ?? categoryLabel(template.category)}</Text>
    {template.description ? <Text style={styles.muted}>{template.description}</Text> : null}
    {readBlocks(template.exercises).map((block, index) => <View key={index} style={styles.section}>
      {block.repeat ? <Text style={styles.eyebrow}>Repeat {block.repeat} sets</Text> : null}
      {block.steps.map((exercise, i) => <View key={i}>
        <Text style={styles.title}>{exercise.name}</Text>
        <Text style={styles.muted}>{summarizeStep(exercise)}</Text>
        {exercise.notes ? <Text style={styles.muted}>{exercise.notes}</Text> : null}
      </View>)}
    </View>)}
    {onPlan ? <Button label={proposing ? "Propose workout" : "Add to week"} icon={proposing ? "people-outline" : "calendar-outline"} variant="primary" disabled={busy} onPress={onPlan} /> : null}
    {onLog ? <Button label="Log performance" icon="barbell-outline" onPress={onLog} disabled={busy} /> : null}
  </WorkoutSheet>;
}
